import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  HiOutlineBuildingOffice2,
  HiOutlineDocumentText,
  HiOutlineMapPin,
  HiOutlineReceiptPercent,
  HiOutlineWrenchScrewdriver,
} from 'react-icons/hi2';
import B2BDashboard from '../b2b/B2BDashboard';
import B2BContracts from '../b2b/B2BContracts';
import B2BLocations from '../b2b/B2BLocations';
import B2BInvoices from '../b2b/B2BInvoices';
import '../b2b/B2BPages.css';

const TABS = [
  { id: 'orders', label: 'Work Orders & Support', icon: HiOutlineWrenchScrewdriver },
  { id: 'contracts', label: 'AMC Contracts', icon: HiOutlineDocumentText },
  { id: 'locations', label: 'Sites & Blocks', icon: HiOutlineMapPin },
  { id: 'invoices', label: 'Invoices & Billing', icon: HiOutlineReceiptPercent },
];

export default function ManagerB2BHub({ initialTab = 'orders' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get('tab');
  const resolvedInitial = TABS.some((t) => t.id === paramTab) ? paramTab : initialTab;
  const [activeTab, setActiveTab] = useState(resolvedInitial);

  useEffect(() => {
    if (paramTab && TABS.some((t) => t.id === paramTab) && paramTab !== activeTab) {
      setActiveTab(paramTab);
    }
  }, [paramTab]);

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    setSearchParams(tabId === 'orders' ? {} : { tab: tabId }, { replace: true });
  };

  return (
    <div className="admin-page">
      <div
        className="card"
        style={{
          padding: '16px 20px',
          marginBottom: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: '#eff6ff',
                color: '#2563eb',
                display: 'grid',
                placeItems: 'center',
                fontSize: '1.2rem',
              }}
            >
              <HiOutlineBuildingOffice2 />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>B2B Society &amp; Enterprise Hub</h2>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--sub)' }}>
                Manage B2B work orders, AMC contracts, society blocks, and invoices in one place.
              </p>
            </div>
          </div>
        </div>

        <div className="tabs-bar" style={{ margin: 0, flexWrap: 'wrap' }}>
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => handleTabChange(tab.id)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Icon /> {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'orders' && <B2BDashboard onSwitchTab={handleTabChange} embedded />}
      {activeTab === 'contracts' && <B2BContracts />}
      {activeTab === 'locations' && <B2BLocations />}
      {activeTab === 'invoices' && <B2BInvoices />}
    </div>
  );
}
