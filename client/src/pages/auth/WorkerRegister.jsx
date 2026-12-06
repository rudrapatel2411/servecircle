import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  HiOutlineArrowRight,
  HiOutlineArrowLeft,
  HiOutlineCheckCircle,
  HiOutlineWrenchScrewdriver,
  HiOutlineBolt,
  HiOutlineSparkles,
  HiOutlineTruck,
  HiOutlineHome,
  HiOutlineHeart,
  HiOutlineShieldCheck,
  HiOutlineMapPin,
  HiOutlineCalendarDays,
  HiOutlineTv,
  HiOutlineCube,
  HiOutlineBriefcase,
  HiOutlineAcademicCap,
  HiOutlineBuildingOffice2,
  HiOutlineSun,
  HiOutlineUsers,
  HiOutlineCake,
  HiOutlineMagnifyingGlass,
} from 'react-icons/hi2';
import LanguageToggle from '../../components/LanguageToggle';
import { requestApi, requestAuth, saveSession } from '../../utils/authSession';
import { setWorkerSession } from '../worker/workerApi';
import { SkeletonCardGrid } from '../../components/ui';
import './AuthPages.css';

const CATEGORY_ICONS = {
  'home-repairs': HiOutlineWrenchScrewdriver,
  'vehicle-services': HiOutlineTruck,
  'cleaning-hygiene': HiOutlineSparkles,
  'home-it-smart-devices': HiOutlineTv,
  'care-family': HiOutlineHeart,
  'utility-daily-help': HiOutlineHome,
  'learning-support': HiOutlineAcademicCap,
  'property-society': HiOutlineBuildingOffice2,
  'seasonal-festive': HiOutlineBolt,
  'furniture-decor': HiOutlineCube,
  'garden-outdoor': HiOutlineSun,
  'packers-movers': HiOutlineTruck,
  'health-wellness': HiOutlineShieldCheck,
  'kids-elderly-care': HiOutlineUsers,
  'pet-services': HiOutlineHeart,
  'food-kitchen': HiOutlineCake,
  'travel-commute': HiOutlineMapPin,
  'society-management': HiOutlineBriefcase,
  'events-hub': HiOutlineCalendarDays,
};

const EXPERIENCE_OPTIONS = [
  { value: 'fresher', label: 'Fresher (No experience — will learn)' },
  { value: '1_2_years', label: '1–2 Years Experience' },
  { value: '3_5_years', label: '3–5 Years Experience' },
  { value: '5_plus', label: '5+ Years (Expert Level)' },
];

const WorkerRegister = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(1); // 1 = Basic Info, 2 = Skills, 3 = Success
  const [categories, setCategories] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [activeCategoryId, setActiveCategoryId] = useState('');
  const [skillQuery, setSkillQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [submittedResult, setSubmittedResult] = useState(null);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    city: '',
    address: '',
    skillIds: [],
    experienceBand: 'fresher',
    experienceNotes: '',
  });

  useEffect(() => {
    let mounted = true;
    requestApi('/api/catalog/categories')
      .then((res) => {
        if (!mounted) return;
        const cats = res.categories || [];
        setCategories(cats);
        if (cats.length > 0) setActiveCategoryId(cats[0].id);
      })
      .catch((err) => {
        if (mounted) setError(err.message || 'Failed to load service catalog');
      })
      .finally(() => {
        if (mounted) setCatalogLoading(false);
      });
    return () => { mounted = false; };
  }, []);

  const update = (key, value) => {
    if (error) setError('');
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const toggleSkill = (skillId) => {
    if (error) setError('');
    setForm((prev) => ({
      ...prev,
      skillIds: prev.skillIds.includes(skillId)
        ? prev.skillIds.filter((s) => s !== skillId)
        : [...prev.skillIds, skillId],
    }));
  };

  const selectedCategoryObj = categories.find((c) => c.id === activeCategoryId);
  const selectedSkillObjects = categories
    .flatMap((c) => c.skills || [])
    .filter((s) => form.skillIds.includes(s.id));

  const trimmedQuery = skillQuery.trim().toLowerCase();
  const visibleSkills = trimmedQuery
    ? categories
        .flatMap((c) => (c.skills || []).map((s) => ({ ...s, categoryName: c.name })))
        .filter((s) => s.name.toLowerCase().includes(trimmedQuery) || s.categoryName.toLowerCase().includes(trimmedQuery))
    : selectedCategoryObj?.skills || [];

  const validateStep1 = () => {
    if (form.fullName.trim().length < 2) {
      return 'Please enter your full name (at least 2 characters).';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      return 'Please enter a valid email address.';
    }
    if (!/^[0-9+\-\s]{10,15}$/.test(form.phone.trim())) {
      return 'Please enter a valid 10–15 digit mobile number.';
    }
    if (form.password.length < 8) {
      return `Password must be at least 8 characters (currently ${form.password.length}).`;
    }
    if (form.city.trim().length < 2) {
      return 'Please enter your city (at least 2 characters).';
    }
    return null;
  };

  const handleNextStep = () => {
    const validationError = validateStep1();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError('');
    setStep(2);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step === 1) {
      handleNextStep();
      return;
    }
    if (form.skillIds.length === 0) {
      setError('Please select at least one skill to apply for.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await requestAuth('/api/auth/register/worker', {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        city: form.city.trim(),
        address: form.address.trim() || undefined,
        experienceBand: form.experienceBand,
        experienceNotes: form.experienceNotes.trim() || undefined,
        skillIds: form.skillIds,
      });

      const sessionData = { token: data.token, user: data.user };
      saveSession(sessionData);
      setWorkerSession(sessionData);
      setSubmittedResult(data);
      setStep(3);
    } catch (err) {
      setError(err.message || 'Registration failed. Please check your details.');
    } finally {
      setLoading(false);
    }
  };

  const renderTopBar = (rightLink) => (
    <header className="auth-top-bar">
      <div className="container auth-top-bar-inner">
        <Link to="/" className="navbar-logo" style={{ textDecoration: 'none' }}>
          <div className="navbar-logo-icon" style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'var(--sc-dark-accent, #1E40AF)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v10" />
              <path d="M8 12h8" />
            </svg>
          </div>
          <span className="logo-text" style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--sc-dark-accent, #1E40AF)' }}>ServeCircle</span>
        </Link>
        <div className="auth-top-bar-actions" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <LanguageToggle />
          {rightLink}
        </div>
      </div>
    </header>
  );

  // ── Step 3: Success Screen ──
  if (step === 3) {
    const apps = submittedResult?.applications || [];
    return (
      <div className="auth-page">
        {renderTopBar(
          <Link to="/" className="btn btn-outline btn-sm" style={{ borderRadius: '20px', padding: '6px 14px', fontWeight: 600, fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
            ← <span className="sc-hide-phone">Back to </span>Home
          </Link>
        )}

        <div className="container" style={{ maxWidth: '620px', textAlign: 'center', padding: '48px 20px' }}>
          <HiOutlineCheckCircle size={56} style={{ color: '#16a34a', marginBottom: '12px' }} />
          <h1 style={{ fontSize: '1.8rem', fontWeight: 900, color: 'var(--navy-900)', marginBottom: '10px' }}>
            Account Created & Skill Applications Submitted!
          </h1>
          <p style={{ color: 'var(--navy-500)', fontSize: '0.96rem', lineHeight: 1.6, marginBottom: '24px' }}>
            Your worker profile (<strong>{submittedResult?.workerProfile?.workerCode}</strong>) is registered. The next step is to <strong>visit your nearest ServeCircle Hub/Office</strong> for a brief in-person interview and practical skill test.
          </p>

          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px', marginBottom: '20px', textAlign: 'left' }}>
            <h3 style={{ fontWeight: 800, fontSize: '0.9rem', marginBottom: '10px' }}>Submitted Skill Applications</h3>
            {apps.map((app) => (
              <div key={app.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #e2e8f0', fontSize: '0.86rem' }}>
                <div>
                  <strong>{app.skill?.name}</strong> <span style={{ color: '#64748b' }}>({app.skill?.category?.name})</span>
                  <div style={{ fontSize: '0.76rem', color: '#64748b' }}>ID: {app.applicationCode}</div>
                </div>
                <span className="pill s-info" style={{ alignSelf: 'center' }}>{app.status}</span>
              </div>
            ))}
          </div>

          <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: '12px', padding: '18px', marginBottom: '20px', textAlign: 'left' }}>
            <h3 style={{ fontWeight: 800, color: '#92400e', marginBottom: '10px', fontSize: '0.95rem' }}>What Happens Next?</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {[
                { num: '1.', text: 'Visit ServeCircle Hub with your Aadhar Card / ID proof.' },
                { num: '2.', text: 'You will have a short interview and practical skill demonstration.' },
                { num: '3.', text: 'Our team will activate your skills after clearing the test.' },
                { num: '4.', text: 'If you are a Fresher/Junior, you will shadow a Senior Pro for supervised jobs.' },
                { num: '5.', text: 'Track Admin review, test dates, and results in your Worker Onboarding Portal.' },
              ].map((item) => (
                <div key={item.num} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '0.84rem', color: '#78350f' }}>
                  <strong>{item.num}</strong>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '14px', marginBottom: '24px', fontSize: '0.85rem', color: '#166534' }}>
            <HiOutlineMapPin style={{ verticalAlign: 'middle', marginRight: '6px' }} />
            <strong>ServeCircle Hub, {form.city || 'Ahmedabad'}</strong> — Our team will contact you on{' '}
            <strong>{form.phone}</strong> to schedule your visit slot.
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => navigate('/worker', { replace: true })}
              className="btn btn-primary"
              style={{ fontSize: '0.96rem', padding: '12px 26px' }}
            >
              Go to Worker Onboarding Portal <HiOutlineArrowRight style={{ marginLeft: '6px' }} />
            </button>
            <Link to="/login" className="btn btn-outline" style={{ fontSize: '0.96rem', padding: '12px 24px' }}>
              Go to Sign In
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      {renderTopBar(
        <Link to="/login" className="btn btn-outline btn-sm" style={{ borderRadius: '20px', padding: '6px 14px', fontWeight: 600, fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
          <span className="sc-hide-phone">Already Registered? </span>Sign In
        </Link>
      )}

      <div className="container auth-grid">
        {/* LEFT: Form Panel */}
        <section className="auth-panel">
          {/* Progress Steps */}
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '22px' }}>
            {[
              { n: 1, label: 'Basic Info' },
              { n: 2, label: 'Skills & Experience' },
            ].map((s, i) => (
              <div key={s.n} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: '0.8rem',
                    background: step >= s.n ? 'var(--primary-600)' : '#e2e8f0',
                    color: step >= s.n ? 'white' : '#94a3b8',
                  }}
                >
                  {step > s.n ? '✓' : s.n}
                </div>
                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: step >= s.n ? 'var(--navy-800)' : '#94a3b8' }}>
                  {s.label}
                </span>
                {i < 1 && <div style={{ width: '32px', height: '2px', background: step > s.n ? 'var(--primary-500)' : '#e2e8f0' }} />}
              </div>
            ))}
          </div>

          <span className="auth-kicker">{step === 1 ? 'Join as a Worker' : 'Step 2 of 2'}</span>
          <h1 className="auth-title" style={{ marginBottom: '6px' }}>
            {step === 1 ? 'Register & Apply for Skills' : 'Your Skills & Services'}
          </h1>
          <p className="auth-subtitle" style={{ marginBottom: '20px' }}>
            {step === 1
              ? 'Step 1 of 2 — Enter your personal & contact details to create your worker account.'
              : 'Choose your service categories, specific skills, and experience level.'}
          </p>

          {error && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '10px 14px', borderRadius: '10px', marginBottom: '16px', fontSize: '0.88rem' }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {step === 1 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '14px' }}>
                <div>
                  <label className="form-label">Full Name *</label>
                  <input
                    className="form-input"
                    required
                    value={form.fullName}
                    onChange={(e) => update('fullName', e.target.value)}
                    placeholder="As on Aadhar Card"
                  />
                </div>
                <div>
                  <label className="form-label">Email Address *</label>
                  <input
                    type="email"
                    className="form-input"
                    required
                    value={form.email}
                    onChange={(e) => update('email', e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div>
                  <label className="form-label">Mobile Number *</label>
                  <input
                    className="form-input"
                    required
                    value={form.phone}
                    onChange={(e) => update('phone', e.target.value)}
                    placeholder="10-digit mobile"
                  />
                </div>
                <div>
                  <label className="form-label">Password (min 8 chars) *</label>
                  <input
                    type="password"
                    className="form-input"
                    required
                    minLength={8}
                    value={form.password}
                    onChange={(e) => update('password', e.target.value)}
                    placeholder="Minimum 8 characters"
                  />
                  {form.password.length > 0 && form.password.length < 8 && (
                    <div style={{ fontSize: '0.76rem', color: '#b45309', marginTop: '4px' }}>
                      {form.password.length}/8 characters minimum
                    </div>
                  )}
                </div>
                <div>
                  <label className="form-label">Your City *</label>
                  <input
                    className="form-input"
                    required
                    value={form.city}
                    onChange={(e) => update('city', e.target.value)}
                    placeholder="e.g., Ahmedabad, Surat, Vadodara"
                  />
                </div>
                <div>
                  <label className="form-label">Address (Optional)</label>
                  <input
                    className="form-input"
                    value={form.address}
                    onChange={(e) => update('address', e.target.value)}
                    placeholder="Area / Street"
                  />
                </div>

                <div className="auth-form-footer" style={{ gridColumn: '1 / -1', marginTop: '12px' }}>
                  <span className="auth-hint">
                    Already registered? <Link to="/login" className="auth-alt-link">Sign in</Link>
                  </span>
                  <button type="button" onClick={handleNextStep} className="btn btn-primary">
                    Next: Select Skills <HiOutlineArrowRight style={{ marginLeft: '6px' }} />
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                {/* Search Skills */}
                <div style={{ marginBottom: '16px' }}>
                  <label className="form-label">Search Skills Across All Categories</label>
                  <div style={{ position: 'relative' }}>
                    <HiOutlineMagnifyingGlass
                      size={16}
                      style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }}
                    />
                    <input
                      className="form-input"
                      style={{ paddingLeft: '36px' }}
                      value={skillQuery}
                      onChange={(e) => setSkillQuery(e.target.value)}
                      placeholder="Search e.g. Plumber, AC Technician, Deep Cleaning..."
                    />
                  </div>
                </div>

                {/* Service Category Grid */}
                {!trimmedQuery && (
                  <div style={{ marginBottom: '16px' }}>
                    <label className="form-label">1. Browse Service Category ({categories.length} Categories)</label>
                    {catalogLoading ? (
                      <SkeletonCardGrid count={6} />
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(165px, 100%), 1fr))', gap: '8px', marginTop: '8px', maxHeight: '220px', overflowY: 'auto', paddingRight: '4px' }}>
                        {categories.map((cat) => {
                          const active = cat.id === activeCategoryId;
                          const Icon = CATEGORY_ICONS[cat.slug] || HiOutlineWrenchScrewdriver;
                          const selectedCountInCat = (cat.skills || []).filter((sk) => form.skillIds.includes(sk.id)).length;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setActiveCategoryId(cat.id)}
                              style={{
                                padding: '9px 12px',
                                borderRadius: '10px',
                                border: `2px solid ${active ? 'var(--primary-500)' : '#e2e8f0'}`,
                                background: active ? 'var(--primary-50)' : 'white',
                                cursor: 'pointer',
                                textAlign: 'left',
                                fontSize: '0.78rem',
                                fontWeight: 700,
                                color: active ? 'var(--primary-700)' : 'var(--navy-700)',
                                transition: 'all 0.15s ease',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '6px',
                              }}
                            >
                              <span style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                                <Icon size={17} style={{ flexShrink: 0 }} />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cat.name}</span>
                              </span>
                              {selectedCountInCat > 0 && (
                                <span style={{ fontSize: '0.7rem', background: '#1E40AF', color: 'white', borderRadius: '999px', padding: '1px 7px', flexShrink: 0 }}>
                                  {selectedCountInCat}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Skills Selection */}
                {(trimmedQuery || selectedCategoryObj) && (
                  <div style={{ marginBottom: '16px', padding: '14px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem', marginBottom: '8px', color: 'var(--navy-800)' }}>
                      {trimmedQuery
                        ? `Matching Skills (${visibleSkills.length})`
                        : `2. Specific Skills in ${selectedCategoryObj.name} (Select all that apply) *`}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {visibleSkills.length === 0 ? (
                        <span style={{ fontSize: '0.82rem', color: '#64748b' }}>No matching skills found.</span>
                      ) : (
                        visibleSkills.map((skill) => {
                          const selected = form.skillIds.includes(skill.id);
                          return (
                            <button
                              key={skill.id}
                              type="button"
                              onClick={() => toggleSkill(skill.id)}
                              style={{
                                padding: '6px 13px',
                                borderRadius: '100px',
                                border: `2px solid ${selected ? 'var(--primary-500)' : '#e2e8f0'}`,
                                background: selected ? 'var(--primary-500)' : 'white',
                                color: selected ? 'white' : 'var(--navy-700)',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                transition: 'all 0.15s ease',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              {selected && <HiOutlineCheckCircle style={{ fontSize: '0.9rem' }} />}
                              {skill.name}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {selectedSkillObjects.length > 0 && (
                  <div style={{ marginBottom: '16px', padding: '10px 12px', borderRadius: '10px', background: '#eff6ff', border: '1px solid #bfdbfe', fontSize: '0.82rem', color: '#1e3a8a' }}>
                    <strong>Selected Skills ({selectedSkillObjects.length}):</strong>{' '}
                    {selectedSkillObjects.map((s) => s.name).join(', ')}
                  </div>
                )}

                {/* Experience Level Cards */}
                <div style={{ marginBottom: '16px' }}>
                  <label className="form-label" style={{ marginBottom: '8px', display: 'block' }}>
                    3. Your Experience Level *
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {EXPERIENCE_OPTIONS.map((opt) => {
                      const active = form.experienceBand === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => update('experienceBand', opt.value)}
                          style={{
                            padding: '10px 14px',
                            borderRadius: '10px',
                            border: `2px solid ${active ? 'var(--primary-500)' : '#e2e8f0'}`,
                            background: active ? 'var(--primary-50)' : 'white',
                            cursor: 'pointer',
                            textAlign: 'left',
                            fontSize: '0.84rem',
                            fontWeight: 700,
                            color: active ? 'var(--primary-700)' : 'var(--navy-700)',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Experience Summary */}
                <div style={{ marginBottom: '18px' }}>
                  <label className="form-label">Experience Summary (Optional)</label>
                  <input
                    className="form-input"
                    value={form.experienceNotes}
                    onChange={(e) => update('experienceNotes', e.target.value)}
                    placeholder="Certifications, past work, tools you own..."
                  />
                </div>

                <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
                  <button type="button" onClick={() => setStep(1)} className="btn btn-outline" style={{ flex: 1 }}>
                    <HiOutlineArrowLeft /> Back
                  </button>
                  <button type="submit" disabled={loading} className="btn btn-primary" style={{ flex: 2 }}>
                    {loading ? 'Submitting Application...' : 'Submit Application'} {!loading && <HiOutlineArrowRight />}
                  </button>
                </div>
              </div>
            )}
          </form>
        </section>

        {/* RIGHT: Info Panel */}
        <aside className="auth-panel">
          <h2 className="auth-side-title">How the Process Works</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {[
              { num: '1.', title: 'Register Online', desc: 'Fill your details and choose your service categories & specific skills.' },
              { num: '2.', title: 'Visit ServeCircle Hub', desc: 'Come to our office with your Aadhar Card for a short interview and practical skill test.' },
              { num: '3.', title: 'Get Approved', desc: 'Our team verifies your skills and activates your worker profile within 24 hours.' },
              { num: '4.', title: 'Rookie / Junior Training', desc: 'If new, you will shadow a Senior Pro for supervised jobs while building experience.' },
              { num: '5.', title: 'Start Earning Solo', desc: 'Once approved, receive jobs directly with instant payouts and zero commission on pass-throughs.' },
            ].map((item) => (
              <div key={item.title} className="auth-role-card">
                <div className="auth-role-head">
                  <span className="auth-role-name">{item.num} {item.title}</span>
                </div>
                <p className="auth-role-text">{item.desc}</p>
              </div>
            ))}
          </div>
          <div style={{ marginTop: '16px', background: '#f0fdf4', borderRadius: '10px', padding: '14px', fontSize: '0.8rem', color: '#166534' }}>
            <HiOutlineShieldCheck style={{ verticalAlign: 'middle', marginRight: '6px' }} />
            <strong>100% Secure:</strong> Your data is encrypted. Physical ID verification happens at our ServeCircle Hub only.
          </div>
        </aside>
      </div>
    </div>
  );
};

export default WorkerRegister;
