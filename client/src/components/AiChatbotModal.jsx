import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  HiOutlineChatBubbleLeftRight,
  HiOutlineClock,
  HiOutlineMicrophone,
  HiOutlinePaperAirplane,
  HiOutlinePlus,
  HiOutlineSparkles,
  HiOutlineStopCircle,
  HiOutlineTrash,
  HiXMark,
} from 'react-icons/hi2';
import MovingAiAvatar from './MovingAiAvatar';
import { getSession } from '../utils/authSession.js';
import {
  QUICK_PROMPTS,
  buildConversationTitle,
  createNewConversation,
  formatRelativeTime,
  generateAiReply,
  loadConversations,
  saveConversations,
} from '../utils/aiChatbotEngine.js';
import './AiChatbotModal.css';

function renderFormattedText(text) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <span key={idx}>{part}</span>;
  });
}

export default function AiChatbotModal({ isOpen, onClose, panel = 'customer' }) {
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const session = getSession();
  const userId = session?.user?.id || session?.user?.email || 'guest';
  const userName = session?.user?.fullName?.split(' ')[0] || session?.user?.name?.split(' ')[0] || 'there';

  const [conversations, setConversations] = useState(() => loadConversations(userId, panel));
  const [activeId, setActiveId] = useState(() => loadConversations(userId, panel)[0]?.id || null);
  const [inputValue, setInputValue] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [isHistoryOpenMobile, setIsHistoryOpenMobile] = useState(false);

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const recognitionRef = useRef(null);
  const baseInputBeforeVoiceRef = useRef('');
  const latestInputRef = useRef('');
  const wantListeningRef = useRef(false);
  const voiceHadErrorRef = useRef(false);

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }, []);

  // Reload conversations if user changes
  useEffect(() => {
    const loaded = loadConversations(userId, panel);
    setConversations(loaded);
    setActiveId((prev) => (loaded.some((c) => c.id === prev) ? prev : loaded[0]?.id || null));
  }, [userId, panel]);

  // Persist conversations
  useEffect(() => {
    saveConversations(userId, conversations);
  }, [userId, conversations]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) || conversations[0] || null,
    [conversations, activeId]
  );

  // Scroll to bottom when messages change
  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [isOpen, activeConversation?.messages?.length, isThinking]);

  // Lock body scroll & handle Escape key
  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isHistoryOpenMobile) {
          setIsHistoryOpenMobile(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, isHistoryOpenMobile, onClose]);

  // Stop voice recognition on close or unmount
  useEffect(() => {
    if (!isOpen) {
      wantListeningRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      setIsListening(false);
    }
  }, [isOpen]);

  useEffect(() => () => {
    wantListeningRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  }, []);

  // Auto-resize textarea & keep latestInputRef synced for voice typing
  useEffect(() => {
    latestInputRef.current = inputValue;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [inputValue]);

  const stopVoiceTyping = () => {
    wantListeningRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const startRecognitionSession = (langOverride) => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceError('Voice typing is not supported in this browser. Please use Chrome, Edge, or Safari.');
      wantListeningRef.current = false;
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      const langMap = { hi: 'hi-IN', gu: 'gu-IN', en: 'en-IN' };
      const chosenLang = langOverride || langMap[i18n?.language?.slice(0, 2)] || 'en-IN';
      recognition.lang = chosenLang;
      recognition.interimResults = true;
      // Use continuous=false + auto-restart onend to avoid Android Chrome duplicate-text bugs
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      voiceHadErrorRef.current = false;
      baseInputBeforeVoiceRef.current = latestInputRef.current ? `${latestInputRef.current.trim()} ` : '';

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        let finalTranscript = '';
        let interimTranscript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += `${piece} `;
          } else {
            interimTranscript += piece;
          }
        }
        const combined = `${baseInputBeforeVoiceRef.current}${finalTranscript}${interimTranscript}`.trimStart();
        latestInputRef.current = combined;
        setInputValue(combined);
      };

      recognition.onerror = (event) => {
        const err = event?.error;
        if (err === 'language-not-supported' && chosenLang !== 'en-IN') {
          startRecognitionSession('en-IN');
          return;
        }
        if (err === 'no-speech') {
          // On quiet pause, let onend restart if user still wants to listen
          return;
        }
        voiceHadErrorRef.current = true;
        wantListeningRef.current = false;
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          setVoiceError('Microphone access was denied. Please allow mic permission in your browser.');
        } else if (err === 'audio-capture') {
          setVoiceError('No microphone found or mic is in use by another app.');
        } else if (err === 'network') {
          setVoiceError('Speech recognition needs an active internet connection & Chrome/Edge/Safari.');
        } else if (err !== 'aborted') {
          setVoiceError('Could not capture voice clearly. Please try again.');
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (wantListeningRef.current && !voiceHadErrorRef.current) {
          window.setTimeout(() => {
            if (wantListeningRef.current) {
              startRecognitionSession(chosenLang);
            }
          }, 120);
        } else {
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      wantListeningRef.current = false;
      setVoiceError('Unable to start microphone.');
      setIsListening(false);
    }
  };

  const toggleVoiceTyping = async () => {
    setVoiceError('');
    if (isListening || wantListeningRef.current) {
      stopVoiceTyping();
      return;
    }

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setVoiceError('Microphone requires HTTPS or localhost. Over local Wi-Fi IP on phone, use HTTPS.');
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceError('Voice typing is not supported in this browser. Please use Chrome, Edge, or Safari.');
      return;
    }

    // Pre-flight microphone permission so browsers prompt cleanly before SpeechRecognition starts
    if (navigator?.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch (err) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setVoiceError('Microphone permission denied. Please allow mic access in browser settings.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setVoiceError('No microphone detected on this device.');
        } else {
          setVoiceError('Could not access microphone. Please check device audio permissions.');
        }
        return;
      }
    }

    wantListeningRef.current = true;
    startRecognitionSession();
  };

  const handleNewChat = () => {
    const fresh = createNewConversation(panel);
    setConversations((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
    setIsHistoryOpenMobile(false);
    setInputValue('');
    textareaRef.current?.focus();
  };

  const handleSelectConversation = (id) => {
    setActiveId(id);
    setIsHistoryOpenMobile(false);
  };

  const handleDeleteConversation = (e, id) => {
    e.stopPropagation();
    setConversations((prev) => {
      const filtered = prev.filter((c) => c.id !== id);
      if (filtered.length === 0) {
        const fresh = createNewConversation(panel);
        setActiveId(fresh.id);
        return [fresh];
      }
      if (activeId === id) {
        setActiveId(filtered[0].id);
      }
      return filtered;
    });
  };

  const sendMessage = (overrideText) => {
    const text = String(overrideText ?? inputValue).trim();
    if (!text || isThinking) return;

    if (isListening) {
      stopVoiceTyping();
    }

    const targetId = activeConversation?.id;
    if (!targetId) return;

    const userMsg = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      text,
      timestamp: Date.now(),
    };

    setInputValue('');
    setVoiceError('');
    setConversations((prev) =>
      prev.map((conv) => {
        if (conv.id !== targetId) return conv;
        const isFirst = conv.messages.length === 0;
        return {
          ...conv,
          title: isFirst ? buildConversationTitle(text) : conv.title,
          updatedAt: Date.now(),
          messages: [...conv.messages, userMsg],
        };
      })
    );

    setIsThinking(true);
    window.setTimeout(() => {
      const reply = generateAiReply(text, { panel, userName });
      const aiMsg = {
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        text: reply.text,
        actions: reply.actions || [],
        timestamp: Date.now(),
      };
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id !== targetId) return conv;
          return {
            ...conv,
            updatedAt: Date.now(),
            messages: [...conv.messages, aiMsg],
          };
        })
      );
      setIsThinking(false);
    }, 520);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleActionClick = (path) => {
    onClose();
    navigate(path);
  };

  if (!isOpen) return null;

  const avatarState = isListening ? 'listening' : isThinking ? 'thinking' : 'idle';
  const messages = activeConversation?.messages || [];

  return (
    <div
      className="sc-ai-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="ServeCircle AI Assistant"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sc-ai-shell">
        {/* Mobile backdrop when history drawer is open */}
        {isHistoryOpenMobile && (
          <div
            className="sc-ai-history-scrim"
            onClick={() => setIsHistoryOpenMobile(false)}
            aria-hidden="true"
          />
        )}

        {/* ── Left Sidebar: Chat History ── */}
        <aside className={`sc-ai-sidebar${isHistoryOpenMobile ? ' open' : ''}`} aria-label="Chat history">
          <div className="sc-ai-sidebar-head">
            <div className="sc-ai-sidebar-title">
              <HiOutlineClock />
              <span>Chat History</span>
            </div>
            <button
              type="button"
              className="sc-ai-sidebar-close-mobile"
              onClick={() => setIsHistoryOpenMobile(false)}
              aria-label="Close history"
            >
              <HiXMark />
            </button>
          </div>

          <button type="button" className="sc-ai-new-chat-btn" onClick={handleNewChat}>
            <HiOutlinePlus />
            <span>New Chat</span>
          </button>

          <div className="sc-ai-history-list">
            {conversations.map((conv) => {
              const isActive = conv.id === activeConversation?.id;
              const lastMsg = conv.messages[conv.messages.length - 1];
              return (
                <div
                  key={conv.id}
                  role="button"
                  tabIndex={0}
                  className={`sc-ai-history-item${isActive ? ' active' : ''}`}
                  onClick={() => handleSelectConversation(conv.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectConversation(conv.id);
                    }
                  }}
                >
                  <div className="sc-ai-history-item-icon">
                    <HiOutlineChatBubbleLeftRight />
                  </div>
                  <div className="sc-ai-history-item-body">
                    <div className="sc-ai-history-item-title">{conv.title}</div>
                    <div className="sc-ai-history-item-meta">
                      <span>{lastMsg ? `${conv.messages.length} msgs` : 'Empty'}</span>
                      <span>·</span>
                      <span>{formatRelativeTime(conv.updatedAt)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="sc-ai-history-del"
                    aria-label={`Delete ${conv.title}`}
                    title="Delete chat"
                    onClick={(e) => handleDeleteConversation(e, conv.id)}
                  >
                    <HiOutlineTrash />
                  </button>
                </div>
              );
            })}
          </div>
        </aside>

        {/* ── Right Main Workspace ── */}
        <section className="sc-ai-main">
          {/* Top Header with Moving AI Avatar */}
          <header className="sc-ai-header">
            <div className="sc-ai-header-left">
              <button
                type="button"
                className="sc-ai-header-btn sc-ai-history-toggle"
                onClick={() => setIsHistoryOpenMobile(true)}
                aria-label="Open chat history"
                title="Chat history"
              >
                <HiOutlineClock />
                <span className="sc-ai-hide-xs">History</span>
              </button>

              <div className="sc-ai-brand">
                <MovingAiAvatar size={52} state={avatarState} />
                <div className="sc-ai-brand-copy">
                  <div className="sc-ai-brand-name">
                    <span>ServeCircle AI</span>
                    <span className="sc-ai-badge">
                      <HiOutlineSparkles /> Smart
                    </span>
                  </div>
                  <div className={`sc-ai-status sc-ai-status--${avatarState}`}>
                    <span className="sc-ai-status-dot" />
                    <span>
                      {isListening
                        ? 'Listening to your voice...'
                        : isThinking
                          ? 'Thinking...'
                          : 'Online · Interactive Assistant'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="sc-ai-header-actions">
              <button
                type="button"
                className="sc-ai-header-btn sc-ai-new-mobile"
                onClick={handleNewChat}
                aria-label="New chat"
                title="New chat"
              >
                <HiOutlinePlus />
              </button>
              <button
                type="button"
                className="sc-ai-header-btn sc-ai-close-btn"
                onClick={onClose}
                aria-label="Close AI chat"
                title="Close"
              >
                <HiXMark />
              </button>
            </div>
          </header>

          {/* Messages Stream */}
          <div className="sc-ai-messages">
            {messages.length === 0 ? (
              <div className="sc-ai-welcome">
                <MovingAiAvatar size={96} state={avatarState} />
                <h3>Hi {userName}, how can I help today?</h3>
                <p>
                  Ask anything by typing or tapping the mic. Move your cursor or tap anywhere on
                  screen — I&apos;m right here with you!
                </p>

                <div className="sc-ai-quick-grid">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="sc-ai-quick-chip"
                      onClick={() => sendMessage(item.prompt)}
                    >
                      <HiOutlineSparkles />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`sc-ai-msg-row sc-ai-msg-row--${msg.role === 'user' ? 'user' : 'assistant'}`}
                  >
                    <div className="sc-ai-msg-bubble">
                      <div className="sc-ai-msg-text">{renderFormattedText(msg.text)}</div>
                      {Array.isArray(msg.actions) && msg.actions.length > 0 && (
                        <div className="sc-ai-msg-actions">
                          {msg.actions.map((act) => (
                            <button
                              key={act.path}
                              type="button"
                              className="sc-ai-action-pill"
                              onClick={() => handleActionClick(act.path)}
                            >
                              {act.label} →
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="sc-ai-msg-time">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                ))}

                {isThinking && (
                  <div className="sc-ai-msg-row sc-ai-msg-row--assistant">
                    <div className="sc-ai-msg-bubble sc-ai-typing-bubble">
                      <span className="sc-ai-typing-dot" />
                      <span className="sc-ai-typing-dot" />
                      <span className="sc-ai-typing-dot" />
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Voice / Error Banner */}
          {(isListening || voiceError) && (
            <div className={`sc-ai-voice-banner${voiceError ? ' error' : ''}`}>
              {voiceError ? (
                <span>{voiceError}</span>
              ) : (
                <>
                  <span className="sc-ai-voice-pulse" />
                  <span>Listening... Speak clearly, tap mic again to stop.</span>
                </>
              )}
            </div>
          )}

          {/* Bottom Composer (Typing + Mic + Send) */}
          <footer className="sc-ai-composer">
            <div className={`sc-ai-input-wrap${isListening ? ' listening' : ''}`}>
              <textarea
                ref={textareaRef}
                rows={1}
                className="sc-ai-textarea"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isListening ? 'Listening... speak now' : 'Type a message or tap mic to speak...'}
                aria-label="Message ServeCircle AI"
              />

              <div className="sc-ai-composer-btns">
                <button
                  type="button"
                  className={`sc-ai-mic-btn${isListening ? ' active' : ''}`}
                  onClick={toggleVoiceTyping}
                  aria-label={isListening ? 'Stop voice typing' : 'Start voice typing'}
                  title={
                    speechSupported
                      ? isListening
                        ? 'Stop voice typing'
                        : 'Voice typing (Mic)'
                      : 'Voice typing not supported in this browser'
                  }
                >
                  {isListening ? <HiOutlineStopCircle /> : <HiOutlineMicrophone />}
                </button>

                <button
                  type="button"
                  className="sc-ai-send-btn"
                  onClick={() => sendMessage()}
                  disabled={!inputValue.trim() || isThinking}
                  aria-label="Send message"
                  title="Send"
                >
                  <HiOutlinePaperAirplane />
                </button>
              </div>
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}
