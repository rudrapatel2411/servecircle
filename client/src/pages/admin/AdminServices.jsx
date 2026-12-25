import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  HiOutlinePlus,
  HiOutlinePencilSquare,
  HiOutlineTrash,
  HiOutlineArchiveBox,
  HiOutlineMagnifyingGlass,
  HiOutlineArrowPath,
  HiOutlineSquares2X2,
  HiOutlineBolt,
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineXMark,
  HiOutlineShieldCheck,
} from 'react-icons/hi2';
import {
  fetchAdminCatalogConfig,
  createAdminService,
  updateAdminServiceConfig,
  deleteAdminService,
  createAdminSkill,
} from '../../utils/bookingApi';
import { getServiceImage } from '../../utils/serviceImages';
import { AlertBanner, SkeletonTable, StatusPill } from '../../components/ui';
import Pagination from '../../components/Pagination';
import '../Dashboard.css';
import './AdminPages.css';

const WORKFLOW_OPTIONS = [
  { value: 'common', label: 'Standard Visit & Checklist (common)' },
  { value: 'inspection', label: 'Inspection & Fault Diagnosis (inspection)' },
  { value: 'cleaning', label: 'Deep Cleaning w/ Before & After Photos (cleaning)' },
  { value: 'quote_first', label: 'Survey & Quote-First Estimation (quote_first)' },
  { value: 'emergency', label: 'Rapid Emergency Response (emergency)' },
];

const DURATION_PRESETS = [30, 45, 60, 90, 120, 180];

const PHOTO_PRESETS = [
  { label: 'AC & Appliance', url: '/ac-repair-uploaded.png' },
  { label: 'Home Cleaning', url: '/sofa-cleaning-uploaded.jpg' },
  { label: 'Carpenter & Repair', url: '/carpenter-visit-uploaded.png' },
  { label: 'Tech & Wi-Fi', url: '/wifi-setup-uploaded.jpg' },
  { label: 'Garden & Outdoor', url: '/garden-design-uploaded.jpg' },
  { label: 'Kitchen & Cook', url: '/cook-for-day-uploaded.jpg' },
  { label: 'Vehicle Care', url: '/car-wash-uploaded.png' },
  { label: 'Driver & Travel', url: '/driver-demand-uploaded.jpg' },
];

const FEATURE_SWITCHES = [
  { key: 'allowFast', title: 'Allow FAST Matching', desc: 'Instant live nearby worker dispatch' },
  { key: 'allowAdvance', title: 'Allow ADVANCE Scheduling', desc: 'Date & time-slot booking' },
  { key: 'isAdvanceOriented', title: 'Advance-Oriented', desc: 'Requires Ultra Plan for FAST dispatch' },
  { key: 'isEmergencyEligible', title: '24/7 Emergency SOS', desc: 'Appears in Urgent Admin SOS queue' },
  { key: 'isActive', title: 'Visible to Customers', desc: 'Published in catalog, search & checkout' },
];

const toSlug = (text) =>
  String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

const buildEmptyForm = (categories = []) => {
  const firstCat = categories[0] || null;
  const firstSkill = firstCat?.skills?.[0] || null;
  return {
    name: '',
    slug: '',
    slugEdited: false,
    description: '',
    categoryId: firstCat?.id || '',
    requiredSkillId: firstSkill?.id || '',
    standardPrice: 499,
    premiumPrice: 899,
    estimatedDurationMin: 60,
    defaultBookingMode: 'FAST',
    allowFast: true,
    allowAdvance: true,
    isAdvanceOriented: false,
    isEmergencyEligible: false,
    workflowKey: 'common',
    imageUrl: '',
    tagsText: '',
    isActive: true,
  };
};

const AdminServices = () => {
  const { t } = useTranslation();
  const [catalog, setCatalog] = useState({ categories: [], services: [], plans: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  // Add / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [form, setForm] = useState(buildEmptyForm([]));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Inline Quick Skill Creator
  const [addingSkill, setAddingSkill] = useState(false);
  const [newSkillName, setNewSkillName] = useState('');
  const [savingSkill, setSavingSkill] = useState(false);

  const loadCatalog = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchAdminCatalogConfig();
      setCatalog({
        categories: Array.isArray(res?.categories) ? res.categories : [],
        services: Array.isArray(res?.services) ? res.services : [],
        plans: Array.isArray(res?.plans) ? res.plans : [],
      });
    } catch (err) {
      setError(err.message || 'Unable to load service catalog');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) setModalOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modalOpen, saving]);

  const flashNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 4000);
  };

  const selectedCategoryObj = useMemo(
    () => catalog.categories.find((c) => c.id === form.categoryId) || null,
    [catalog.categories, form.categoryId]
  );

  const availableSkills = useMemo(
    () => (Array.isArray(selectedCategoryObj?.skills) ? selectedCategoryObj.skills : []),
    [selectedCategoryObj]
  );

  const stats = useMemo(() => {
    const all = catalog.services;
    return {
      total: all.length,
      active: all.filter((s) => s.isActive).length,
      fast: all.filter((s) => s.allowFast && s.isActive).length,
      emergency: all.filter((s) => s.isEmergencyEligible && s.isActive).length,
      categories: catalog.categories.length,
    };
  }, [catalog]);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.services.filter((svc) => {
      if (categoryFilter !== 'ALL' && svc.categoryId !== categoryFilter) return false;
      if (statusFilter === 'ACTIVE' && !svc.isActive) return false;
      if (statusFilter === 'HIDDEN' && svc.isActive) return false;
      if (modeFilter === 'FAST' && !svc.allowFast) return false;
      if (modeFilter === 'ADVANCE' && !svc.allowAdvance) return false;
      if (modeFilter === 'EMERGENCY' && !svc.isEmergencyEligible) return false;
      if (q) {
        const tagsStr = Array.isArray(svc.tags) ? svc.tags.join(' ') : '';
        const haystack = `${svc.name} ${svc.slug} ${svc.category?.name || ''} ${svc.requiredSkill?.name || ''} ${tagsStr}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [catalog.services, search, categoryFilter, statusFilter, modeFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter, statusFilter, modeFilter]);

  const pagedServices = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredServices.slice(start, start + pageSize);
  }, [filteredServices, page, pageSize]);

  const openCreateModal = () => {
    setEditingService(null);
    setForm(buildEmptyForm(catalog.categories));
    setFormError('');
    setAddingSkill(false);
    setNewSkillName('');
    setModalOpen(true);
  };

  const openEditModal = (svc) => {
    const wfCfg = svc.workflowConfig && typeof svc.workflowConfig === 'object' ? svc.workflowConfig : {};
    setEditingService(svc);
    setForm({
      name: svc.name || '',
      slug: svc.slug || '',
      slugEdited: true,
      description: svc.description || '',
      categoryId: svc.categoryId || '',
      requiredSkillId: svc.requiredSkillId || '',
      standardPrice: Number(svc.standardPrice ?? svc.basePrice ?? 499),
      premiumPrice: Number(svc.premiumPrice ?? svc.standardPrice ?? 899),
      estimatedDurationMin: Number(svc.estimatedDurationMin ?? 60),
      defaultBookingMode: svc.defaultBookingMode || 'FAST',
      allowFast: Boolean(svc.allowFast),
      allowAdvance: Boolean(svc.allowAdvance),
      isAdvanceOriented: Boolean(svc.isAdvanceOriented),
      isEmergencyEligible: Boolean(svc.isEmergencyEligible),
      workflowKey: svc.workflowKey || 'common',
      imageUrl: wfCfg.imageUrl || '',
      tagsText: Array.isArray(svc.tags) ? svc.tags.join(', ') : '',
      isActive: Boolean(svc.isActive),
    });
    setFormError('');
    setAddingSkill(false);
    setNewSkillName('');
    setModalOpen(true);
  };

  const handleCategoryChange = (nextCategoryId) => {
    const cat = catalog.categories.find((c) => c.id === nextCategoryId);
    const firstSkillId = cat?.skills?.[0]?.id || '';
    setForm((prev) => ({
      ...prev,
      categoryId: nextCategoryId,
      requiredSkillId: firstSkillId,
    }));
  };

  const handleCreateQuickSkill = async () => {
    if (!form.categoryId) {
      setFormError('Select a category before creating a skill.');
      return;
    }
    if (newSkillName.trim().length < 2) {
      setFormError('Skill name must be at least 2 characters.');
      return;
    }
    setSavingSkill(true);
    setFormError('');
    try {
      const res = await createAdminSkill({
        categoryId: form.categoryId,
        name: newSkillName.trim(),
      });
      const createdSkill = res?.skill;
      if (createdSkill) {
        await loadCatalog();
        setForm((prev) => ({ ...prev, requiredSkillId: createdSkill.id }));
        setNewSkillName('');
        setAddingSkill(false);
      }
    } catch (err) {
      setFormError(err.message || 'Could not create skill');
    } finally {
      setSavingSkill(false);
    }
  };

  const handleSaveService = async (e) => {
    e.preventDefault();
    setFormError('');

    if (form.name.trim().length < 2) {
      setFormError('Service name must be at least 2 characters.');
      return;
    }
    if (!form.categoryId || !form.requiredSkillId) {
      setFormError('Select both Category and Required Skill.');
      return;
    }
    if (!form.allowFast && !form.allowAdvance) {
      setFormError('Enable at least one booking mode (FAST or ADVANCE).');
      return;
    }

    const standardPrice = Math.max(1, Math.round(Number(form.standardPrice) || 0));
    const premiumPrice = Math.max(standardPrice, Math.round(Number(form.premiumPrice) || standardPrice));
    const estimatedDurationMin = Math.min(1440, Math.max(10, Math.round(Number(form.estimatedDurationMin) || 60)));
    const tags = form.tagsText
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);

    const defaultBookingMode =
      form.defaultBookingMode === 'FAST' && form.allowFast
        ? 'FAST'
        : form.defaultBookingMode === 'ADVANCE' && form.allowAdvance
        ? 'ADVANCE'
        : form.allowFast
        ? 'FAST'
        : 'ADVANCE';

    const payload = {
      name: form.name.trim(),
      ...(editingService ? {} : form.slug.trim() ? { slug: toSlug(form.slug) } : {}),
      description: form.description.trim() || null,
      categoryId: form.categoryId,
      requiredSkillId: form.requiredSkillId,
      basePrice: standardPrice,
      standardPrice,
      premiumPrice,
      estimatedDurationMin,
      defaultBookingMode,
      allowFast: form.allowFast,
      allowAdvance: form.allowAdvance,
      isAdvanceOriented: form.isAdvanceOriented,
      isEmergencyEligible: form.isEmergencyEligible,
      workflowKey: form.workflowKey,
      imageUrl: form.imageUrl.trim() || null,
      tags,
      isActive: form.isActive,
    };

    setSaving(true);
    try {
      if (editingService) {
        await updateAdminServiceConfig(editingService.id, payload);
        flashNotice(`Updated "${payload.name}" — changes are live for customers immediately.`);
      } else {
        await createAdminService(payload);
        flashNotice(`Added "${payload.name}" to the live catalog.`);
      }
      setModalOpen(false);
      await loadCatalog();
    } catch (err) {
      setFormError(err.message || 'Unable to save service');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (svc) => {
    try {
      await updateAdminServiceConfig(svc.id, { isActive: !svc.isActive });
      flashNotice(`${svc.name} is now ${svc.isActive ? 'hidden from customers' : 'active and visible'}.`);
      await loadCatalog();
    } catch (err) {
      setError(err.message || 'Failed to update service status');
    }
  };

  const handleQuickModeToggle = async (svc, field) => {
    const nextVal = !svc[field];
    if (field === 'allowFast' && !nextVal && !svc.allowAdvance) {
      setError('Cannot disable both FAST and ADVANCE modes on a service.');
      return;
    }
    if (field === 'allowAdvance' && !nextVal && !svc.allowFast) {
      setError('Cannot disable both FAST and ADVANCE modes on a service.');
      return;
    }
    try {
      await updateAdminServiceConfig(svc.id, { [field]: nextVal });
      await loadCatalog();
      flashNotice(`Updated ${svc.name}.`);
    } catch (err) {
      setError(err.message || 'Failed to update booking mode');
    }
  };

  const handleDeleteOrArchive = async (svc) => {
    const bookingsCount = svc._count?.bookings || 0;
    const promptMsg =
      bookingsCount > 0
        ? `"${svc.name}" has ${bookingsCount} booking(s). Archive it so existing bookings remain safe while hiding it from customers?`
        : `Permanently delete "${svc.name}" from the catalog?`;
    if (!window.confirm(promptMsg)) return;

    try {
      const res = await deleteAdminService(svc.id, { archive: bookingsCount > 0 });
      flashNotice(res?.message || `Updated "${svc.name}".`);
      await loadCatalog();
    } catch (err) {
      setError(err.message || 'Failed to remove service');
    }
  };

  return (
    <div className="page-content" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">{t('admin.services', 'Service Catalog Manager')}</h1>
          <p className="page-subtitle">
            Add new services, edit pricing, duration, categories &amp; visibility in real time across Customer &amp; Worker portals.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Link to="/admin/bookings" className="btn btn-outline" style={{ textDecoration: 'none' }}>
            <HiOutlineShieldCheck /> Plan Entitlements
          </Link>
          <button type="button" className="btn btn-outline" onClick={loadCatalog} disabled={loading}>
            <HiOutlineArrowPath /> {loading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button type="button" className="pb sz-s" onClick={openCreateModal}>
            <HiOutlinePlus /> Add Service
          </button>
        </div>
      </div>

      {notice && <AlertBanner tone="ok" message={notice} />}
      {error && <AlertBanner tone="er" message={error} />}

      {/* KPI Strip */}
      <div className="sc-analytics-kpi-grid">
        {[
          { label: 'Total Catalog Services', value: stats.total, sub: `${stats.categories} categories`, icon: <HiOutlineSquares2X2 />, color: '#1646D6' },
          { label: 'Live / Visible', value: stats.active, sub: `${stats.total - stats.active} hidden`, icon: <HiOutlineCheckCircle />, color: '#059669' },
          { label: 'FAST Dispatch Ready', value: stats.fast, sub: 'Instant matching', icon: <HiOutlineBolt />, color: '#d97706' },
          { label: '24/7 Emergency Eligible', value: stats.emergency, sub: 'Admin SOS queue', icon: <HiOutlineExclamationTriangle />, color: '#dc2626' },
        ].map((card) => (
          <div key={card.label} className="stat-card sc-analytics-kpi-card">
            <div className="stat-icon" style={{ background: `${card.color}15`, color: card.color }}>
              {card.icon}
            </div>
            <div className="sc-kpi-body">
              <div className="sc-kpi-top">
                <span className="stat-value">{loading ? '—' : card.value}</span>
                <span className="stat-change positive">{card.sub}</span>
              </div>
              <div className="stat-label">{card.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Filters Toolbar */}
      <div className="admin-toolbar" style={{ marginBottom: 0 }}>
        <div className="search-input-wrap">
          <HiOutlineMagnifyingGlass className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder="Search service name, slug, skill, or tag..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="filter-group" style={{ flexWrap: 'wrap' }}>
          <select
            className="filter-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="ALL">All Categories ({catalog.categories.length})</option>
            {catalog.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            className="filter-select"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            aria-label="Filter by mode"
          >
            <option value="ALL">All Modes</option>
            <option value="FAST">FAST Enabled</option>
            <option value="ADVANCE">ADVANCE Enabled</option>
            <option value="EMERGENCY">Emergency Eligible</option>
          </select>
          <select
            className="filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active (Visible)</option>
            <option value="HIDDEN">Hidden / Archived</option>
          </select>
        </div>
      </div>

      {/* Services Table / Responsive Cards */}
      {loading ? (
        <SkeletonTable rows={8} columns={6} />
      ) : filteredServices.length === 0 ? (
        <div className="card" style={{ padding: '36px 20px', textAlign: 'center' }}>
          <strong style={{ fontSize: '1rem', color: 'var(--ink)' }}>No matching services found</strong>
          <p style={{ margin: '6px 0 14px', color: 'var(--sub)', fontSize: '0.88rem' }}>
            Try adjusting your filters or click Add Service to create a new listing.
          </p>
          <button type="button" className="pb sz-s" onClick={openCreateModal}>
            <HiOutlinePlus /> Add Service
          </button>
        </div>
      ) : (
        <>
          <div className="admin-table-wrap">
            <table className="data-table sc-table-cards">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Category &amp; Skill</th>
                  <th>Pricing &amp; Duration</th>
                  <th>Modes</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedServices.map((svc) => {
                  const thumb = getServiceImage(svc);
                  const bookingsCount = svc._count?.bookings || 0;
                  return (
                    <tr key={svc.id} style={!svc.isActive ? { opacity: 0.7 } : undefined}>
                      <td data-label="Service">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, textAlign: 'left' }}>
                          <img
                            src={thumb}
                            alt={svc.name}
                            style={{
                              width: '46px',
                              height: '46px',
                              borderRadius: '12px',
                              objectFit: 'cover',
                              flexShrink: 0,
                              border: '1px solid rgba(255,255,255,0.9)',
                            }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ display: 'block', color: 'var(--ink)' }}>{svc.name}</strong>
                            <div style={{ fontSize: '0.74rem', color: '#64748b', wordBreak: 'break-all' }}>
                              {svc.slug} {bookingsCount > 0 ? `· ${bookingsCount} booking(s)` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td data-label="Category & Skill">
                        <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{svc.category?.name || '—'}</div>
                        <div style={{ fontSize: '0.76rem', color: '#64748b' }}>{svc.requiredSkill?.name || '—'}</div>
                      </td>
                      <td data-label="Pricing & Duration">
                        <div style={{ fontWeight: 800, color: '#0f172a' }}>
                          Std ₹{svc.standardPrice} <span style={{ color: '#64748b', fontWeight: 600 }}>/ Pro ₹{svc.premiumPrice}</span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{svc.estimatedDurationMin} min · {svc.workflowKey}</div>
                      </td>
                      <td data-label="Modes">
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${svc.allowFast ? 'btn-primary' : 'btn-outline'}`}
                            onClick={() => handleQuickModeToggle(svc, 'allowFast')}
                            title="Toggle FAST mode"
                          >
                            FAST
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${svc.allowAdvance ? 'btn-primary' : 'btn-outline'}`}
                            onClick={() => handleQuickModeToggle(svc, 'allowAdvance')}
                            title="Toggle ADVANCE mode"
                          >
                            ADVANCE
                          </button>
                          {svc.isEmergencyEligible && (
                            <StatusPill tone="er" label="SOS" />
                          )}
                        </div>
                      </td>
                      <td data-label="Status">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(svc)}
                          style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
                          title="Click to toggle visibility"
                        >
                          <StatusPill tone={svc.isActive ? 'ok' : 'neutral'} label={svc.isActive ? 'Active' : 'Hidden'} />
                        </button>
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            onClick={() => openEditModal(svc)}
                            aria-label={`Edit ${svc.name}`}
                          >
                            <HiOutlinePencilSquare /> Edit
                          </button>
                          <button
                            type="button"
                            className="btn-icon-sm danger"
                            onClick={() => handleDeleteOrArchive(svc)}
                            title={bookingsCount > 0 ? 'Archive service' : 'Delete service'}
                            aria-label={bookingsCount > 0 ? `Archive ${svc.name}` : `Delete ${svc.name}`}
                          >
                            {bookingsCount > 0 ? <HiOutlineArchiveBox /> : <HiOutlineTrash />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={page}
            totalItems={filteredServices.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[12, 24, 48]}
            itemName="services"
          />
        </>
      )}

      {/* Add / Edit Service Studio Modal */}
      {modalOpen && (
        <div
          className="sc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-service-modal-title"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="sc-svc-studio-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="sc-svc-studio-header">
              <div className="sc-svc-studio-title-wrap">
                <img
                  className="sc-svc-studio-thumb"
                  src={getServiceImage({ slug: form.slug || 'preview', imageUrl: form.imageUrl.trim() || undefined })}
                  alt={form.name || 'Service preview'}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h2
                      id="admin-service-modal-title"
                      style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--ink)' }}
                    >
                      {editingService ? `Edit: ${editingService.name}` : 'Create New Service'}
                    </h2>
                    <StatusPill
                      tone={form.isActive ? 'ok' : 'neutral'}
                      label={form.isActive ? 'Live Catalog' : 'Hidden'}
                    />
                  </div>
                  <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {selectedCategoryObj?.name || 'Choose Category'} · /{form.slug || 'service-slug'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn-icon-sm"
                onClick={() => !saving && setModalOpen(false)}
                aria-label="Close service editor"
              >
                <HiOutlineXMark />
              </button>
            </div>

            <form onSubmit={handleSaveService} className="sc-svc-studio-form">
              <div className="sc-svc-studio-body">
                {/* Left Column: Structured Sections */}
                <div className="sc-svc-form-col">
                  {formError && <AlertBanner tone="er" message={formError} />}

                  {/* 1. Identity & Taxonomy */}
                  <div className="sc-svc-section">
                    <div className="sc-svc-section-head">
                      <span>1. Service Identity &amp; Category</span>
                    </div>

                    <div className="sc-svc-2col">
                      <div>
                        <label className="lb">Service Name *</label>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="e.g., Split AC Jet Servicing"
                          value={form.name}
                          required
                          onChange={(e) => {
                            const nextName = e.target.value;
                            setForm((prev) => ({
                              ...prev,
                              name: nextName,
                              slug: !editingService && !prev.slugEdited ? toSlug(nextName) : prev.slug,
                            }));
                          }}
                        />
                      </div>
                      <div>
                        <label className="lb">URL Slug {editingService ? '(Locked)' : '*'}</label>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="split-ac-jet-servicing"
                          value={form.slug}
                          disabled={Boolean(editingService)}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              slug: toSlug(e.target.value),
                              slugEdited: true,
                            }))
                          }
                        />
                      </div>
                    </div>

                    <div className="sc-svc-2col">
                      <div>
                        <label className="lb">Category *</label>
                        <select
                          className="input-field"
                          value={form.categoryId}
                          onChange={(e) => handleCategoryChange(e.target.value)}
                          required
                        >
                          <option value="">Select Category</option>
                          {catalog.categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <label className="lb" style={{ marginBottom: 0 }}>Required Worker Skill *</label>
                          <button
                            type="button"
                            onClick={() => setAddingSkill((v) => !v)}
                            style={{
                              background: 'none',
                              border: 0,
                              color: 'var(--bl, #1646D6)',
                              fontWeight: 700,
                              fontSize: '0.76rem',
                              cursor: 'pointer',
                              padding: 0,
                            }}
                          >
                            {addingSkill ? 'Cancel' : '+ New Skill'}
                          </button>
                        </div>
                        {addingSkill ? (
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <input
                              type="text"
                              className="input-field"
                              placeholder="e.g., Solar Panel Technician"
                              value={newSkillName}
                              onChange={(e) => setNewSkillName(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={savingSkill}
                              onClick={handleCreateQuickSkill}
                            >
                              {savingSkill ? 'Adding...' : 'Add'}
                            </button>
                          </div>
                        ) : (
                          <select
                            className="input-field"
                            value={form.requiredSkillId}
                            onChange={(e) => setForm((prev) => ({ ...prev, requiredSkillId: e.target.value }))}
                            required
                          >
                            <option value="">Select Skill</option>
                            {availableSkills.map((sk) => (
                              <option key={sk.id} value={sk.id}>
                                {sk.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="lb">Customer Description</label>
                      <textarea
                        className="input-field"
                        rows={2}
                        placeholder="Describe scope, checklist inclusions, and customer benefits..."
                        value={form.description}
                        onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                      />
                    </div>
                  </div>

                  {/* 2. Pricing Tiers & SLA */}
                  <div className="sc-svc-section">
                    <div className="sc-svc-section-head">
                      <span>2. Pricing Tiers &amp; Duration</span>
                      {Number(form.standardPrice) > 0 && Number(form.premiumPrice) >= Number(form.standardPrice) && (
                        <span style={{ color: '#047857', fontWeight: 700, textTransform: 'none' }}>
                          Pro +{Math.round(((Number(form.premiumPrice) - Number(form.standardPrice)) / Number(form.standardPrice)) * 100)}%
                        </span>
                      )}
                    </div>

                    <div className="sc-svc-3col">
                      <div>
                        <label className="lb">Standard Price (₹) *</label>
                        <input
                          type="number"
                          min={1}
                          max={500000}
                          className="input-field"
                          value={form.standardPrice}
                          required
                          onChange={(e) => setForm((prev) => ({ ...prev, standardPrice: e.target.value }))}
                        />
                      </div>
                      <div>
                        <label className="lb">Premium Pro Price (₹) *</label>
                        <input
                          type="number"
                          min={1}
                          max={500000}
                          className="input-field"
                          value={form.premiumPrice}
                          required
                          onChange={(e) => setForm((prev) => ({ ...prev, premiumPrice: e.target.value }))}
                        />
                      </div>
                      <div>
                        <label className="lb">Duration (Minutes)</label>
                        <input
                          type="number"
                          min={10}
                          max={1440}
                          className="input-field"
                          value={form.estimatedDurationMin}
                          onChange={(e) => setForm((prev) => ({ ...prev, estimatedDurationMin: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="sc-svc-duration-chips">
                      <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 700, alignSelf: 'center', marginRight: '4px' }}>
                        Quick duration:
                      </span>
                      {DURATION_PRESETS.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          className={`sc-svc-chip-btn ${Number(form.estimatedDurationMin) === mins ? 'active' : ''}`}
                          onClick={() => setForm((prev) => ({ ...prev, estimatedDurationMin: mins }))}
                        >
                          {mins >= 60 ? `${mins / 60} hr` : `${mins} min`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3. Dispatch Modes & Visibility Switches */}
                  <div className="sc-svc-section">
                    <div className="sc-svc-section-head">
                      <span>3. Dispatch Modes &amp; Visibility</span>
                    </div>

                    <div className="sc-svc-2col">
                      <div>
                        <label className="lb">Default Booking Mode</label>
                        <select
                          className="input-field"
                          value={form.defaultBookingMode}
                          onChange={(e) => setForm((prev) => ({ ...prev, defaultBookingMode: e.target.value }))}
                        >
                          <option value="FAST">FAST (Instant Matching)</option>
                          <option value="ADVANCE">ADVANCE (Scheduled Slot)</option>
                        </select>
                      </div>
                      <div>
                        <label className="lb">Workflow Template</label>
                        <select
                          className="input-field"
                          value={form.workflowKey}
                          onChange={(e) => setForm((prev) => ({ ...prev, workflowKey: e.target.value }))}
                        >
                          {WORKFLOW_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="sc-svc-toggle-grid">
                      {FEATURE_SWITCHES.map((sw) => {
                        const checked = Boolean(form[sw.key]);
                        return (
                          <label key={sw.key} className={`sc-svc-toggle-card ${checked ? 'is-on' : ''}`}>
                            <div style={{ minWidth: 0 }}>
                              <span className="sc-svc-toggle-title">{sw.title}</span>
                              <span className="sc-svc-toggle-desc">{sw.desc}</span>
                            </div>
                            <span className="toggle-switch" style={{ flexShrink: 0 }}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => setForm((prev) => ({ ...prev, [sw.key]: e.target.checked }))}
                              />
                              <span className="toggle-slider" />
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* 4. Photo & Search Tags */}
                  <div className="sc-svc-section">
                    <div className="sc-svc-section-head">
                      <span>4. Cover Photo &amp; Search Tags</span>
                    </div>

                    <div className="sc-svc-2col">
                      <div>
                        <label className="lb">Custom Image URL (Optional)</label>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="/ac-repair-uploaded.png or https://..."
                          value={form.imageUrl}
                          onChange={(e) => setForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                        />
                      </div>
                      <div>
                        <label className="lb">Search Tags (comma separated)</label>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="ac, cooling, gas refill, technician"
                          value={form.tagsText}
                          onChange={(e) => setForm((prev) => ({ ...prev, tagsText: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div>
                      <div style={{ fontSize: '0.73rem', color: '#64748b', fontWeight: 700, marginBottom: '6px' }}>
                        1-Click Cover Presets:
                      </div>
                      <div className="sc-svc-gallery">
                        {PHOTO_PRESETS.map((preset) => (
                          <button
                            key={preset.url}
                            type="button"
                            className={`sc-svc-gallery-btn ${form.imageUrl.trim() === preset.url ? 'active' : ''}`}
                            onClick={() => setForm((prev) => ({ ...prev, imageUrl: preset.url }))}
                            title={preset.label}
                          >
                            <img src={preset.url} alt={preset.label} />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Live Customer Card Preview */}
                <div className="sc-svc-preview-col">
                  <div className="sc-svc-section-head" style={{ paddingLeft: '2px' }}>
                    <span>Live Customer Preview</span>
                  </div>
                  <div className="sc-svc-preview-card" style={!form.isActive ? { opacity: 0.72 } : undefined}>
                    <div className="sc-svc-preview-media">
                      <img
                        src={getServiceImage({ slug: form.slug || 'preview', imageUrl: form.imageUrl.trim() || undefined })}
                        alt={form.name || 'Preview'}
                      />
                      <div className="sc-svc-preview-badges">
                        <span className="sc-svc-preview-pill">{selectedCategoryObj?.name || 'Category'}</span>
                        {!form.isActive ? (
                          <span className="sc-svc-preview-pill" style={{ background: 'rgba(100,116,139,0.9)' }}>Hidden</span>
                        ) : form.isEmergencyEligible ? (
                          <span className="sc-svc-preview-pill" style={{ background: 'rgba(220,38,38,0.9)' }}>24/7 SOS</span>
                        ) : form.allowFast ? (
                          <span className="sc-svc-preview-pill" style={{ background: 'rgba(5,150,105,0.9)' }}>FAST Ready</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="sc-svc-preview-body">
                      <div>
                        <strong style={{ fontSize: '1.04rem', color: 'var(--ink)', display: 'block', lineHeight: 1.25 }}>
                          {form.name.trim() || 'Untitled Service Name'}
                        </strong>
                        <p style={{ margin: '5px 0 0', fontSize: '0.79rem', color: '#64748b', lineHeight: 1.45 }}>
                          {form.description.trim() || 'Customers see your description, inclusions, and matched specialist skill here.'}
                        </p>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>
                        <span style={{ padding: '4px 9px', borderRadius: '999px', background: 'rgba(22,70,214,0.08)', color: '#1646D6' }}>
                          {Number(form.estimatedDurationMin) || 60} min
                        </span>
                        <span style={{ padding: '4px 9px', borderRadius: '999px', background: 'rgba(15,23,42,0.06)' }}>
                          {availableSkills.find((s) => s.id === form.requiredSkillId)?.name || 'Verified Pro'}
                        </span>
                        {form.allowFast && (
                          <span style={{ padding: '4px 9px', borderRadius: '999px', background: 'rgba(5,150,105,0.1)', color: '#047857' }}>
                            FAST
                          </span>
                        )}
                        {form.allowAdvance && (
                          <span style={{ padding: '4px 9px', borderRadius: '999px', background: 'rgba(37,99,235,0.1)', color: '#1d4ed8' }}>
                            ADVANCE
                          </span>
                        )}
                      </div>

                      <div className="sc-svc-preview-tiers">
                        <div className="sc-svc-preview-tier">
                          <span style={{ display: 'block', fontSize: '0.68rem', color: '#64748b', fontWeight: 700 }}>STANDARD</span>
                          <strong style={{ fontSize: '1.05rem', color: '#0f172a' }}>₹{Math.max(1, Number(form.standardPrice) || 0)}</strong>
                        </div>
                        <div className="sc-svc-preview-tier" style={{ background: 'rgba(22,70,214,0.08)', borderColor: 'rgba(22,70,214,0.22)' }}>
                          <span style={{ display: 'block', fontSize: '0.68rem', color: '#1646D6', fontWeight: 700 }}>PREMIUM PRO</span>
                          <strong style={{ fontSize: '1.05rem', color: '#1646D6' }}>₹{Math.max(Number(form.standardPrice) || 0, Number(form.premiumPrice) || 0)}</strong>
                        </div>
                      </div>

                      {editingService?._count?.bookings > 0 && (
                        <div style={{ fontSize: '0.75rem', color: '#475569', background: '#f8fafc', padding: '8px 10px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                          Referenced by <strong>{editingService._count.bookings}</strong> booking(s). Existing booking snapshots remain immutable.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="sc-svc-studio-footer">
                <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                  Default: <strong>{form.defaultBookingMode}</strong> · Workflow: <strong>{form.workflowKey}</strong>
                </div>
                <div className="form-actions" style={{ marginLeft: 'auto' }}>
                  <button type="button" className="btn btn-outline" disabled={saving} onClick={() => setModalOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="pb sz-s" disabled={saving}>
                    {saving ? 'Saving...' : editingService ? 'Save Service Changes' : 'Create Service'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminServices;
