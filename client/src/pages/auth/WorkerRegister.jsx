import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  HiOutlineArrowRight,
  HiOutlineArrowLeft,
  HiOutlineCheckCircle,
  HiOutlineMapPin,
} from 'react-icons/hi2';
import LanguageToggle from '../../components/LanguageToggle';
import { requestApi, requestAuth, saveSession } from '../../utils/authSession';
import { setWorkerSession } from '../worker/workerApi';
import './AuthPages.css';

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

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const toggleSkill = (skillId) => {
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

  const canProceedToStep2 =
    form.fullName.trim().length >= 2 &&
    form.email.includes('@') &&
    form.phone.replace(/\s+/g, '').length >= 10 &&
    form.password.length >= 8 &&
    form.city.trim().length >= 2;

  const canSubmit = form.skillIds.length > 0 && Boolean(form.experienceBand);

  const handleSubmit = async (e) => {
    e.preventDefault();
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

  if (step === 3) {
    const apps = submittedResult?.applications || [];
    return (
      <div className="auth-page">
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
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <LanguageToggle />
              <Link to="/" className="btn btn-outline btn-sm" style={{ borderRadius: '20px', padding: '6px 16px', fontWeight: 600, fontSize: '0.82rem' }}>
                ← Back to Home
              </Link>
            </div>
          </div>
        </header>

        <div className="container" style={{ maxWidth: '620px', textAlign: 'center', padding: '48px 20px' }}>
          <HiOutlineCheckCircle size={56} style={{ color: '#16a34a', marginBottom: '12px' }} />
          <h1 style={{ fontSize: '1.8rem', fontWeight: 900, color: 'var(--navy-900)', marginBottom: '10px' }}>
            Account Created & Skill Applications Submitted!
          </h1>
          <p style={{ color: 'var(--navy-500)', fontSize: '0.96rem', lineHeight: 1.6, marginBottom: '24px' }}>
            Your worker profile (<strong>{submittedResult?.workerProfile?.workerCode}</strong>) is registered. Each selected skill will be reviewed and assessed independently before operational job access unlocks.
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

          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '14px', marginBottom: '24px', fontSize: '0.85rem', color: '#166534' }}>
            <HiOutlineMapPin style={{ verticalAlign: 'middle', marginRight: '6px' }} />
            <strong>Next Step:</strong> Track Admin review, practical test schedule, and results directly in your Worker Onboarding Dashboard.
          </div>

          <button
            type="button"
            onClick={() => navigate('/worker', { replace: true })}
            className="btn btn-primary"
            style={{ fontSize: '1rem', padding: '14px 32px' }}
          >
            Go to Worker Onboarding Portal →
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <LanguageToggle />
            <Link to="/login" className="btn btn-outline btn-sm" style={{ borderRadius: '20px', padding: '6px 16px', fontWeight: 600, fontSize: '0.82rem' }}>
              Already Registered? Sign In
            </Link>
          </div>
        </div>
      </header>

      <div className="container" style={{ maxWidth: '820px', padding: '32px 20px' }}>
        <div className="auth-panel" style={{ padding: '28px' }}>
          <span className="auth-kicker">Worker Onboarding</span>
          <h1 className="auth-title" style={{ marginBottom: '6px' }}>Register & Apply for Skills</h1>
          <p className="auth-subtitle" style={{ marginBottom: '20px' }}>
            Step {step} of 2 — {step === 1 ? 'Personal & Contact Details' : 'Select Skills & Experience'}
          </p>

          {error && (
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '10px 14px', borderRadius: '10px', marginBottom: '16px', fontSize: '0.88rem' }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {step === 1 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                <div>
                  <label className="form-label">Full Name *</label>
                  <input
                    className="form-input"
                    required
                    value={form.fullName}
                    onChange={(e) => update('fullName', e.target.value)}
                    placeholder="e.g., Karan Patel"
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
                    placeholder="karan@example.com"
                  />
                </div>
                <div>
                  <label className="form-label">Mobile Number *</label>
                  <input
                    className="form-input"
                    required
                    value={form.phone}
                    onChange={(e) => update('phone', e.target.value)}
                    placeholder="9876543210"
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
                </div>
                <div>
                  <label className="form-label">City *</label>
                  <input
                    className="form-input"
                    required
                    value={form.city}
                    onChange={(e) => update('city', e.target.value)}
                    placeholder="e.g., Ahmedabad"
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
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                  <button
                    type="button"
                    disabled={!canProceedToStep2}
                    onClick={() => { setError(''); setStep(2); }}
                    className="btn btn-primary"
                  >
                    Next: Select Skills <HiOutlineArrowRight style={{ marginLeft: '6px' }} />
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <div style={{ marginBottom: '16px' }}>
                  <label className="form-label">1. Browse Service Categories</label>
                  {catalogLoading ? (
                    <p style={{ fontSize: '0.88rem', color: '#64748b' }}>Loading service catalog...</p>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '6px' }}>
                      {categories.map((cat) => {
                        const active = cat.id === activeCategoryId;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setActiveCategoryId(cat.id)}
                            className={`btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`}
                          >
                            {cat.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedCategoryObj && (
                  <div style={{ marginBottom: '18px', padding: '14px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: '8px' }}>
                      2. Select Individual Skills in {selectedCategoryObj.name} (each skill is assessed separately)
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {(selectedCategoryObj.skills || []).map((skill) => {
                        const selected = form.skillIds.includes(skill.id);
                        return (
                          <button
                            key={skill.id}
                            type="button"
                            onClick={() => toggleSkill(skill.id)}
                            style={{
                              padding: '7px 12px',
                              borderRadius: '20px',
                              border: selected ? '2px solid #1E40AF' : '1px solid #cbd5e1',
                              background: selected ? '#dbeafe' : 'white',
                              color: selected ? '#1e3a8a' : '#334155',
                              fontWeight: selected ? 700 : 500,
                              fontSize: '0.82rem',
                              cursor: 'pointer',
                            }}
                          >
                            {selected ? '✓ ' : '+ '}
                            {skill.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedSkillObjects.length > 0 && (
                  <div style={{ marginBottom: '16px', fontSize: '0.84rem', color: '#1e3a8a' }}>
                    <strong>Selected Skills ({selectedSkillObjects.length}):</strong>{' '}
                    {selectedSkillObjects.map((s) => s.name).join(', ')}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px', marginBottom: '18px' }}>
                  <div>
                    <label className="form-label">Experience Level *</label>
                    <select
                      className="form-input"
                      value={form.experienceBand}
                      onChange={(e) => update('experienceBand', e.target.value)}
                    >
                      {EXPERIENCE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Experience Summary (Optional)</label>
                    <input
                      className="form-input"
                      value={form.experienceNotes}
                      onChange={(e) => update('experienceNotes', e.target.value)}
                      placeholder="Certifications, past work, tools you own..."
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                  <button type="button" onClick={() => setStep(1)} className="btn btn-outline">
                    <HiOutlineArrowLeft style={{ marginRight: '6px' }} /> Back
                  </button>
                  <button type="submit" disabled={!canSubmit || loading} className="btn btn-primary">
                    {loading ? 'Submitting Application...' : 'Submit Application'}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};

export default WorkerRegister;
