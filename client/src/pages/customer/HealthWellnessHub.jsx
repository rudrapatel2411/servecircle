import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconTile, StatusPill } from '../../components/ui';
import { HiOutlineArrowLeft, HiOutlineSparkles, HiOutlineHeart, HiOutlineBeaker, HiOutlineShieldCheck, HiOutlineStar, HiOutlineUserCircle, HiOutlineClock, HiOutlineDocumentText } from 'react-icons/hi2';
import '../Dashboard.css';
import './CustomerPages.css';
import PdfViewerModal from '../../components/PdfViewerModal';

const HealthWellnessHub = () => {
 const { t } = useTranslation();
 const [selectedSpecialist, setSelectedSpecialist] = useState(null); // default null to show category grid
 const [labPackage, setLabPackage] = useState('full-body'); 
 const [labStep, setLabStep] = useState(0); 
 const [pdfModalOpen, setPdfModalOpen] = useState(false);
 const [prescriptionFile, setPrescriptionFile] = useState(null);
 const [prescriptionPreview, setPrescriptionPreview] = useState(null);

 const handlePrescriptionSelect = (e) => {
 if (e.target.files && e.target.files[0]) {
 const file = e.target.files[0];
 setPrescriptionFile(file);
 if (file.type.startsWith('image/')) {
 setPrescriptionPreview(URL.createObjectURL(file));
 } else {
 setPrescriptionPreview(null);
 }
 }
 };

 const specialists = {
 physician: [
 { id: 'sp1', name: 'Dr. Aranya Sen', degree: 'MBBS, MD (General Medicine)', experience: '14 Years', rating: 4.9, clinic: 'Manipal Hospitals Alumni', price: 799, avatar: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp2', name: 'Dr. Neha Sharma', degree: 'MBBS, DNB (Internal Medicine)', experience: '9 Years', rating: 4.8, clinic: 'Fortis Clinic Veteran', price: 799, avatar: 'https://images.unsplash.com/photo-1594824813573-246434de83fb?w=100&auto=format&fit=crop&q=80' }
 ],
 physio: [
 { id: 'sp3', name: 'Dr. Rahul Verma (PT)', degree: 'BPT, MPT (Orthopaedics)', experience: '8 Years', rating: 4.9, clinic: 'Sports Injury Specialist', price: 499, avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp4', name: 'Dr. Priya Shah (PT)', degree: 'BPT, MPT (Neuro-rehab)', experience: '11 Years', rating: 5.0, clinic: 'Stroke & Joint Restoration', price: 499, avatar: 'https://images.unsplash.com/photo-1527613426441-4da17471b66d?w=100&auto=format&fit=crop&q=80' }
 ],
 dietitian: [
 { id: 'sp5', name: 'Dt. Shikha Agarwal', degree: 'B.Sc, M.Sc (Clinical Nutrition)', experience: '12 Years', rating: 4.7, clinic: 'Weight & PCOS Expert', price: 599, avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp6', name: 'Dt. Rakesh Kumar', degree: 'PG Diploma in Dietetics', experience: '6 Years', rating: 4.6, clinic: 'Sports Nutrition Hub', price: 499, avatar: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?w=100&auto=format&fit=crop&q=80' }
 ],
 mental: [
 { id: 'sp7', name: 'Dr. Kavita Menon', degree: 'Ph.D in Clinical Psychology', experience: '15 Years', rating: 4.9, clinic: 'Anxiety & Trauma Center', price: 999, avatar: 'https://images.unsplash.com/photo-1551836022-d5d88e9218df?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp8', name: 'Dr. Aman Singh', degree: 'MD (Psychiatry)', experience: '10 Years', rating: 4.8, clinic: 'Mind & Wellness Clinic', price: 1200, avatar: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=100&auto=format&fit=crop&q=80' }
 ],
 derma: [
 { id: 'sp9', name: 'Dr. Sneha Patil', degree: 'MBBS, DDVL', experience: '7 Years', rating: 4.8, clinic: 'Glow Skin Clinic', price: 699, avatar: 'https://images.unsplash.com/photo-1594824436998-efa4c6b8bf81?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp10', name: 'Dr. Vikram Reddy', degree: 'MBBS, MD (Dermatology)', experience: '14 Years', rating: 4.9, clinic: 'Advanced Hair & Skin Center', price: 899, avatar: 'https://images.unsplash.com/photo-1612531386530-97286d97c2d0?w=100&auto=format&fit=crop&q=80' }
 ],
 dentist: [
 { id: 'sp11', name: 'Dr. Priya Desai', degree: 'BDS, MDS (Orthodontics)', experience: '10 Years', rating: 4.8, clinic: 'Smile Dental Clinic', price: 499, avatar: 'https://images.unsplash.com/photo-1594824436998-efa4c6b8bf81?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp12', name: 'Dr. Amit Shah', degree: 'BDS', experience: '12 Years', rating: 4.7, clinic: 'Shah Dental Care', price: 399, avatar: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?w=100&auto=format&fit=crop&q=80' }
 ],
 pediatrician: [
 { id: 'sp13', name: 'Dr. Ananya Roy', degree: 'MBBS, MD (Pediatrics)', experience: '8 Years', rating: 4.9, clinic: 'Kids Care Clinic', price: 699, avatar: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp14', name: 'Dr. Rohan Gupta', degree: 'MBBS, DCH', experience: '15 Years', rating: 4.8, clinic: 'Little Angels Hospital', price: 799, avatar: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=100&auto=format&fit=crop&q=80' }
 ],
 cardiologist: [
 { id: 'sp15', name: 'Dr. Sanjay Mehta', degree: 'MBBS, DM (Cardiology)', experience: '20 Years', rating: 5.0, clinic: 'Heart Institute', price: 1500, avatar: 'https://images.unsplash.com/photo-1612531386530-97286d97c2d0?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp16', name: 'Dr. Meena Iyer', degree: 'MBBS, MD, FACC', experience: '18 Years', rating: 4.9, clinic: 'Iyer Cardiac Centre', price: 1200, avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=100&auto=format&fit=crop&q=80' }
 ],
 orthopedic: [
 { id: 'sp17', name: 'Dr. Vishal Kapoor', degree: 'MBBS, MS (Ortho)', experience: '16 Years', rating: 4.8, clinic: 'Bone & Joint Clinic', price: 900, avatar: 'https://images.unsplash.com/photo-1551836022-d5d88e9218df?w=100&auto=format&fit=crop&q=80' },
 { id: 'sp18', name: 'Dr. Suman Rao', degree: 'MBBS, D.Ortho', experience: '11 Years', rating: 4.7, clinic: 'OrthoCare Hospital', price: 800, avatar: 'https://images.unsplash.com/photo-1527613426441-4da17471b66d?w=100&auto=format&fit=crop&q=80' }
 ]
 };

 const labPackagesData = [
 { id: 'full-body', name: 'Full Body Checkup', tests: '60+ Tests included', price: 599, color: 'var(--status-danger-tint)', border: 'var(--status-danger-soft)', icon: '' },
 { id: 'diabetes', name: 'Diabetes Care', tests: 'HbA1c, FBS, PPBS', price: 399, color: 'var(--status-success-tint)', border: 'var(--status-success-ring)', icon: '' },
 { id: 'vitamins', name: 'Vitamin D & B12', tests: 'Bone & Nerve Health', price: 799, color: 'var(--status-warning-tint)', border: 'var(--status-warning-ring)', icon: '' },
 { id: 'women', name: 'Women\'s Wellness', tests: 'Thyroid, Iron, CBC', price: 999, color: 'var(--accent-violet-tint)', border: 'var(--accent-rose-tint)', icon: '' },
 { id: 'thyroid', name: 'Thyroid Profile', tests: 'T3, T4, TSH', price: 299, color: 'var(--status-info-tint)', border: 'var(--status-info-ring)', icon: '' },
 ];

 const stepsList = [
 { label: t('healthWellness.steps.placed', 'Order Placed'), desc: t('healthWellness.steps.placedDesc', 'Lab order received') },
 { label: t('healthWellness.steps.assigned', 'Phlebotomist Assigned'), desc: t('healthWellness.steps.assignedDesc', 'Expert on the way') },
 { label: t('healthWellness.steps.collected', 'Sample Collected'), desc: t('healthWellness.steps.collectedDesc', 'Sent to diagnostic center') },
 { label: t('healthWellness.steps.dispatched', 'Report Generated'), desc: t('healthWellness.steps.dispatchedDesc', 'Results are ready') },
 { label: 'Doctor Review', desc: 'Free analysis of your test results' }
 ];

 return (
 <div className="page-content" style={{ minHeight: '92vh' }}>
 
 {/* Back Button */}
 <Link to="/customer/general-services" className="sidebar-link" style={{
 display: 'inline-flex', alignItems: 'center', gap: '8px',
 color: 'var(--navy-600)', fontWeight: 700, fontSize: '0.85rem',
 textDecoration: 'none', marginBottom: '20px', width: 'fit-content'
 }}>
 <HiOutlineArrowLeft /> Back to General Services
 </Link>



 <div style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
 gap: '24px',
 marginBottom: '40px'
 }}>
 {/* Roster of Medical Specialists */}
 <div style={{
 background: 'var(--glass)',
 border: '1px solid var(--glass-edge)',
 borderRadius: '26px',
 padding: '28px',
 boxShadow: 'var(--sh-card)'
 }}>
 <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
 <h3 style={{ fontSize: '1.2rem', color: 'var(--navy-800)', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
 <HiOutlineUserCircle style={{ color: 'var(--blue)' }} /> 
 {selectedSpecialist ? 'Available Specialists' : 'Select a Category'}
 </h3>
 {selectedSpecialist && (
 <button 
 onClick={() => setSelectedSpecialist(null)}
 style={{ background: 'none', border: 'none', color: 'var(--blue)', fontWeight: 700, cursor: 'pointer', fontSize: '0.85rem' }}
 >
 &larr; Back to Categories
 </button>
 )}
 </div>

 {!selectedSpecialist ? (
 /* Category Grid View */
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '16px', marginBottom: '10px' }}>
 {[
 { id: 'physician', label: 'General Physician', icon: '' },
 { id: 'physio', label: 'Physiotherapist', icon: '' },
 { id: 'dietitian', label: 'Dietitian', icon: '' },
 { id: 'mental', label: 'Mental Health', icon: '' },
 { id: 'derma', label: 'Dermatologist', icon: '' },
 { id: 'dentist', label: 'Dentist', icon: '' },
 { id: 'pediatrician', label: 'Pediatrician', icon: '' },
 { id: 'cardiologist', label: 'Cardiologist', icon: '' },
 { id: 'orthopedic', label: 'Orthopedic', icon: '' }
 ].map(cat => (
 <button
 key={cat.id}
 onClick={() => setSelectedSpecialist(cat.id)}
 style={{
 padding: '20px 12px',
 borderRadius: '16px',
 border: '1px solid var(--glass-edge)',
 background: 'var(--glass)',
 color: 'var(--navy-800)',
 fontWeight: 700,
 cursor: 'pointer',
 fontSize: '0.85rem',
 display: 'flex',
 flexDirection: 'column',
 alignItems: 'center',
 justifyContent: 'center',
 gap: '12px',
 boxShadow: '0 2px 4px rgba(0,0,0,0.02)',
 transition: 'all 0.2s ease',
 textAlign: 'center'
 }}
 onMouseOver={(e) => { e.currentTarget.style.borderColor = 'var(--blue)'; e.currentTarget.style.background = 'var(--status-info-tint)'; e.currentTarget.style.transform = 'translateY(-2px)'; }}
 onMouseOut={(e) => { e.currentTarget.style.borderColor = 'var(--gray-200)'; e.currentTarget.style.background = 'white'; e.currentTarget.style.transform = 'translateY(0)'; }}
 >
 <span style={{ fontSize: '2rem' }}>{cat.icon}</span>
 {cat.label}
 </button>
 ))}
 </div>
 ) : (
 /* Roster Cards */
 <div className="animate-fade-in-up" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
 {specialists[selectedSpecialist].map((sp) => (
 <div
 key={sp.id}
 style={{
 border: '1px solid var(--glass-edge)',
 borderRadius: '14px',
 padding: '16px',
 display: 'flex',
 gap: '12px',
 alignItems: 'center',
 background: 'linear-gradient(to right, #ffffff, var(--bg-page))'
 }}
 >
 <img
 src={sp.avatar}
 alt={sp.name}
 style={{ width: '56px', height: '56px', borderRadius: '50%', objectFit: 'cover' }}
 />
 <div style={{ flex: 1 }}>
 <h4 style={{ fontSize: '0.95rem', fontWeight: 800, margin: 0, color: 'var(--navy-800)', display: 'flex', alignItems: 'center', gap: '6px' }}>
 {sp.name} <HiOutlineShieldCheck style={{ color: 'var(--blue)', fontSize: '1.1rem' }} title="Verified Medical License" />
 </h4>
 <span style={{ fontSize: '0.72rem', color: 'var(--blue)', fontWeight: 650, display: 'block', marginTop: '2px' }}>
 {sp.degree}
 </span>
 <p style={{ fontSize: '0.72rem', color: 'var(--gray-500)', margin: '4px 0 0 0' }}>
 {sp.experience} • {sp.clinic}
 </p>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', flexWrap: 'wrap', gap: '8px' }}>
 <span style={{ display: 'flex', alignItems: 'center', gap: '2px', fontSize: '0.78rem', color: 'var(--status-warning-text)', fontWeight: 700 }}>
 <HiOutlineStar /> {sp.rating}
 </span>
 <div style={{ display: 'flex', gap: '6px' }}>
 {['physician', 'mental', 'derma', 'dietitian', 'pediatrician', 'cardiologist'].includes(selectedSpecialist) && (
 <Link
 to={`/customer/book?service=${encodeURIComponent('Video Consultation')}&serviceId=video-consult&category=health-wellness&price=299`}
 className="btn btn-outline btn-sm"
 style={{ padding: '6px 10px', fontSize: '0.75rem', borderColor: 'var(--blue)', color: 'var(--blue)' }}
 >
 Video (₹299)
 </Link>
 )}
 <Link
 to={`/customer/book?service=${encodeURIComponent(selectedSpecialist === 'physician' ? 'Doctor Home Visit' : selectedSpecialist + ' Session')}&serviceId=${selectedSpecialist === 'physician' ? 'doctor-visit' : 'health-session'}&category=health-wellness&price=${sp.price}`}
 className="btn btn-primary btn-sm"
 style={{ padding: '6px 10px', fontSize: '0.75rem', background: 'var(--blue)', borderColor: 'var(--blue)' }}
 >
 Visit (₹{sp.price})
 </Link>
 </div>
 </div>
 </div>
 </div>
 ))}
 </div>
 )}
 </div>

 {/* Diagnostics & Lab Sample Tracker */}
 <div style={{
 background: 'var(--glass)',
 border: '1px solid var(--glass-edge)',
 borderRadius: '26px',
 padding: '28px',
 boxShadow: 'var(--sh-card)',
 display: 'flex',
 flexDirection: 'column',
 justifyContent: 'space-between'
 }}>
 <div>
 <h3 style={{ fontSize: '1.2rem', color: 'var(--navy-800)', fontWeight: 800, marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
 <HiOutlineDocumentText style={{ color: 'var(--blue)' }} /> {t('healthWellness.homeLab')}
 </h3>

 {/* Diagnostics choice */}
 <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', overflowX: 'auto', paddingBottom: '12px', scrollbarWidth: 'none' }}>
 {labPackagesData.map(pkg => (
 <button
 key={pkg.id}
 onClick={() => setLabPackage(pkg.id)}
 style={{
 flexShrink: 0,
 width: '180px',
 padding: '16px',
 borderRadius: '16px',
 border: '2px solid',
 borderColor: labPackage === pkg.id ? 'var(--blue)' : 'var(--gray-200)',
 background: labPackage === pkg.id ? 'rgba(59, 130, 246, 0.05)' : 'white',
 cursor: 'pointer',
 display: 'flex',
 flexDirection: 'column',
 alignItems: 'flex-start',
 gap: '12px',
 textAlign: 'left',
 boxShadow: labPackage === pkg.id ? '0 4px 12px rgba(59, 130, 246, 0.1)' : '0 2px 5px rgba(0,0,0,0.02)',
 transition: 'all 0.2s'
 }}
 >
 <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
 <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: pkg.color, border: `1px solid ${pkg.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>
 {pkg.icon}
 </div>
 {labPackage === pkg.id && <div style={{ width: '16px', height: '16px', borderRadius: '50%', background: 'var(--blue)', border: '3px solid white', boxShadow: '0 0 0 1px var(--blue)' }}></div>}
 </div>
 
 <div>
 <span style={{ fontWeight: 800, color: 'var(--navy-800)', display: 'block', fontSize: '0.9rem', marginBottom: '2px' }}>{pkg.name}</span>
 <span style={{ fontSize: '0.7rem', color: 'var(--gray-500)' }}>{pkg.tests}</span>
 </div>
 
 <div style={{ background: 'var(--bg-page)', padding: '4px 8px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800, color: 'var(--navy-700)', width: 'fit-content' }}>
 ₹{pkg.price}
 </div>
 </button>
 ))}
 </div>

 {/* Interactive Lab step simulator */}
 <div style={{
 background: 'var(--gray-50)',
 border: '1px solid var(--glass-edge)',
 borderRadius: '12px',
 padding: '16px',
 marginBottom: '20px'
 }}>
 <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--gray-400)', textTransform: 'uppercase', display: 'block', marginBottom: '12px' }}>
 {t('healthWellness.specimenStatus')}
 </span>
 
 <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', position: 'relative', paddingLeft: '20px' }}>
 <div style={{ position: 'absolute', left: '4px', top: '6px', bottom: '6px', width: '2px', background: 'var(--gray-200)' }} />
 {stepsList.map((step, idx) => {
 const isActive = idx <= labStep;
 return (
 <div key={idx} style={{ position: 'relative' }}>
 <div style={{
 position: 'absolute',
 left: '-20px',
 top: '2px',
 width: '10px',
 height: '10px',
 borderRadius: '50%',
 background: isActive ? 'var(--blue)' : 'var(--gray-300)',
 boxShadow: isActive ? '0 0 6px var(--blue)' : 'none'
 }} />
 <div style={{ fontSize: '0.78rem', fontWeight: isActive ? 800 : 500, color: isActive ? 'var(--navy-800)' : 'var(--gray-400)' }}>
 {step.label}
 </div>
 <span style={{ fontSize: '0.65rem', color: isActive ? 'var(--gray-500)' : 'var(--gray-400)' }}>
 {step.desc}
 </span>
 </div>
 );
 })}
 </div>

 {/* Simulation button */}
 <button
 onClick={() => setLabStep(prev => (prev + 1) % 5)}
 style={{
 width: '100%',
 marginTop: '16px',
 background: 'var(--glass)',
 border: '1px solid var(--glass-edge)',
 borderRadius: '8px',
 padding: '6px 12px',
 fontSize: '0.72rem',
 fontWeight: 800,
 cursor: 'pointer',
 display: 'flex',
 alignItems: 'center',
 justifyContent: 'center',
 gap: '4px'
 }}
 >
 <HiOutlineClock /> {t('healthWellness.simNextStatus')}
 </button>

 {/* Dynamic PDF Report Download */}
 {labStep >= 3 && (
 <div className="animate-fade-in-up" style={{ marginTop: '16px', background: 'var(--status-info-tint)', padding: '12px', borderRadius: '8px', border: '1px dashed var(--blue-hi)', textAlign: 'center' }}>
 <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--blue-deep)', fontWeight: 700, marginBottom: '8px' }}>{t('healthWellnessExt.resultsReady')}</span>
 <button className="btn btn-primary btn-sm" style={{ background: 'var(--blue)', borderColor: 'var(--blue)', padding: '6px 16px', fontSize: '0.8rem', width: '100%', cursor: 'pointer' }} onClick={() => setPdfModalOpen(true)}>
 Download PDF Report
 </button>
 </div>
 )}
 
 {/* Doctor Review Call-to-Action */}
 {labStep === 4 && (
 <div className="animate-fade-in-up" style={{ marginTop: '12px', background: 'var(--bg-page)', padding: '12px', borderRadius: '8px', border: '1px solid var(--blue-hi)', textAlign: 'center' }}>
 <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--blue-deep)', fontWeight: 700, marginBottom: '8px' }}>{t('healthWellnessExt.needHelp')}</span>
 <Link 
 to="/customer/video-consultation?specialty=doctor" 
 className="btn btn-primary btn-sm" 
 style={{ background: 'var(--blue)', borderColor: 'var(--blue)', padding: '8px 16px', fontSize: '0.8rem', width: '100%', display: 'inline-block', textDecoration: 'none' }}
 >
 Connect with Review Doctor Live
 </Link>
 </div>
 )}
 </div>
 </div>

 <div style={{
 background: 'rgba(59, 130, 246, 0.03)',
 border: '1px solid rgba(59, 130, 246, 0.1)',
 borderRadius: '12px',
 padding: '16px',
 display: 'flex',
 justifyContent: 'space-between',
 alignItems: 'center'
 }}>
 <div>
 <span style={{ fontSize: '0.72rem', color: 'var(--gray-400)', display: 'block' }}>{t('healthWellness.packagePrice', 'Package Price')}</span>
 <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--navy-800)' }}>
 ₹{labPackagesData.find(p => p.id === labPackage)?.price}
 </span>
 </div>
 <Link
 to={`/customer/book?service=${encodeURIComponent(labPackagesData.find(p => p.id === labPackage)?.name + ' at Home')}&serviceId=lab-diagnostics&category=health-wellness&price=${labPackagesData.find(p => p.id === labPackage)?.price}&packageCode=${encodeURIComponent(labPackage)}`}
 className="btn btn-primary btn-sm"
 style={{ padding: '8px 16px', background: 'var(--blue)', borderColor: 'var(--blue)' }}
 >
 {t('healthWellness.bookHomeCollection', 'Book Home Collection')}
 </Link>
 </div>
 </div>

 {/* 3. Online Pharmacy & Prescription Upload */}
 <div style={{
 background: 'var(--glass)',
 border: '1px solid var(--glass-edge)',
 borderRadius: '26px',
 padding: '28px',
 boxShadow: 'var(--sh-card)',
 display: 'flex',
 flexDirection: 'column'
 }}>
 <h3 style={{ fontSize: '1.2rem', color: 'var(--navy-800)', fontWeight: 800, marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
 <span style={{ color: 'var(--blue)', fontSize: '1.4rem' }}></span> Express Pharmacy
 </h3>
 <p style={{ fontSize: '0.8rem', color: 'var(--gray-500)', marginBottom: '16px' }}>
 Upload doctor's prescription for 30-minute verified doorstep medicine delivery.
 </p>

 {!prescriptionFile ? (
 <div style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
 {/* Upload File Option */}
 <label style={{
 flex: 1,
 background: 'var(--bg-page)',
 border: '2px dashed var(--gray-300)',
 borderRadius: '12px',
 display: 'flex',
 flexDirection: 'column',
 alignItems: 'center',
 justifyContent: 'center',
 padding: '20px 12px',
 textAlign: 'center',
 cursor: 'pointer',
 transition: 'all 0.2s',
 }}>
 <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: 'var(--glass-edge)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem', marginBottom: '8px' }}>
 
 </div>
 <h4 style={{ margin: '0 0 2px 0', fontSize: '0.82rem', color: 'var(--navy-800)', fontWeight: 800 }}>Upload File</h4>
 <span style={{ fontSize: '0.68rem', color: 'var(--gray-500)' }}>PDF, JPG, or PNG</span>
 <input 
 type="file" 
 accept="image/*,application/pdf" 
 onChange={handlePrescriptionSelect}
 style={{ display: 'none' }} 
 />
 </label>

 {/* Direct Camera Option */}
 <label style={{
 flex: 1,
 background: 'var(--bg-page)',
 border: '2px dashed var(--gray-300)',
 borderRadius: '12px',
 display: 'flex',
 flexDirection: 'column',
 alignItems: 'center',
 justifyContent: 'center',
 padding: '20px 12px',
 textAlign: 'center',
 cursor: 'pointer',
 transition: 'all 0.2s',
 }}>
 <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: 'var(--glass-edge)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem', marginBottom: '8px' }}>
 
 </div>
 <h4 style={{ margin: '0 0 2px 0', fontSize: '0.82rem', color: 'var(--navy-800)', fontWeight: 800 }}>Take Photo</h4>
 <span style={{ fontSize: '0.68rem', color: 'var(--gray-500)' }}>Camera Capture</span>
 <input 
 type="file" 
 accept="image/*" 
 capture="environment"
 onChange={handlePrescriptionSelect}
 style={{ display: 'none' }} 
 />
 </label>
 </div>
 ) : (
 <div style={{ background: 'var(--status-success-tint)', border: '1.5px solid var(--status-success-soft)', borderRadius: '12px', padding: '16px', marginBottom: '16px' }}>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
 <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
 <span style={{ fontSize: '1.4rem' }}></span>
 <div>
 <h5 style={{ margin: 0, fontSize: '0.82rem', fontWeight: 800, color: 'var(--status-success-text)' }}>{prescriptionFile.name}</h5>
 <span style={{ fontSize: '0.68rem', color: 'var(--status-success-text)' }}>{(prescriptionFile.size / 1024).toFixed(1)} KB • Prescription Attached</span>
 </div>
 </div>
 <button 
 type="button" 
 onClick={() => { setPrescriptionFile(null); setPrescriptionPreview(null); }}
 style={{ background: 'none', border: 'none', color: 'var(--status-danger-text)', fontWeight: 800, cursor: 'pointer', fontSize: '0.85rem' }}
 >
 Remove
 </button>
 </div>

 {prescriptionPreview && (
 <div style={{ textAlign: 'center', marginBottom: '10px' }}>
 <img src={prescriptionPreview} alt="Prescription preview" style={{ maxHeight: '100px', borderRadius: '6px', border: '1px solid var(--status-success-ring)' }} />
 </div>
 )}

 <Link
 to={`/customer/book?service=${encodeURIComponent('Express Prescription Medicine Delivery')}&serviceId=pharmacy-delivery&category=health-wellness&price=199&prescriptionAttached=true&prescriptionName=${encodeURIComponent(prescriptionFile.name)}`}
 className="btn btn-primary"
 style={{ display: 'block', width: '100%', padding: '10px', background: 'var(--status-success-text)', borderColor: 'var(--status-success-text)', fontWeight: 800, textAlign: 'center', textDecoration: 'none' }}
 >
 Order Medicines Now (₹199 Delivery) →
 </Link>
 </div>
 )}

 <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--status-warning-tint)', padding: '12px', borderRadius: '8px', border: '1px solid var(--status-warning-ring)' }}>
 <span style={{ fontSize: '1.5rem' }}></span>
 <div>
 <span style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: 'var(--status-warning-text)' }}>10% FLAT OFF</span>
 <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--status-warning-text)' }}>{t('healthWellnessExt.medicinesToday')}</span>
 </div>
 </div>
 </div>
 </div>

 {/* Premium Wellness Therapies */}
        <h3 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--navy-900)', marginBottom: '20px' }}>{t('healthWellnessExt.premiumTherapies')}</h3>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '24px',
          marginBottom: '40px'
        }}>
          {/* IV Drip Therapy */}
          <div 
            className="glass is-clickable" 
            style={{ 
              borderRadius: '26px', 
              padding: '26px', 
              boxShadow: 'var(--sh-card)', 
              display: 'flex', 
              flexDirection: 'column',
              transition: 'transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.2s ease'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <IconTile icon={HiOutlineBeaker} tone="blue" size={44} />
              <StatusPill status="Assigned" label="Nurse Administered" />
            </div>
            <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>{t('healthWellnessExt.ivDrip')}</h4>
            <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--blue)', marginBottom: '8px' }}>₹1,999<span style={{fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-3)'}}> onwards</span></span>
            <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '16px', flex: 1 }}>{t('healthWellnessExt.ivDripDesc')}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Sterile Single-Use Kit</span>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Doctor Tele-Signoff</span>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>45-Min Home Infusion</span>
            </div>
            <Link to="/customer/health-demo?type=iv" className="btn-primary" style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}>
              Consult & Book
            </Link>
          </div>

          {/* Sports Recovery */}
          <div 
            className="glass is-clickable" 
            style={{ 
              borderRadius: '26px', 
              padding: '26px', 
              boxShadow: 'var(--sh-card)', 
              display: 'flex', 
              flexDirection: 'column',
              transition: 'transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.2s ease'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <IconTile icon={HiOutlineSparkles} tone="amber" size={44} />
              <StatusPill status="Pending" label="Theragun PRO & Cupping" />
            </div>
            <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>{t('healthWellnessExt.sportsRecovery')}</h4>
            <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--status-warning-text)', marginBottom: '8px' }}>₹1,699<span style={{fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-3)'}}> onwards</span></span>
            <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '16px', flex: 1 }}>{t('healthWellnessExt.sportsRecoveryDesc')}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Certified Sports Physio</span>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Myofascial Cupping</span>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Assisted PNF Stretch</span>
            </div>
            <Link to="/customer/health-demo?type=sports" className="btn-primary" style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}>
              Consult & Book
            </Link>
          </div>

          {/* Elderly Physio */}
          <div 
            className="glass is-clickable" 
            style={{ 
              borderRadius: '26px', 
              padding: '26px', 
              boxShadow: 'var(--sh-card)', 
              display: 'flex', 
              flexDirection: 'column',
              transition: 'transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.2s ease'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <IconTile icon={HiOutlineHeart} tone="rose" size={44} />
              <StatusPill status="Confirmed" label="Geriatric Specialists" />
            </div>
            <h4 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--ink)', marginBottom: '6px' }}>{t('healthWellnessExt.elderlyCare')}</h4>
            <span style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--blue)', marginBottom: '8px' }}>₹799<span style={{fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-3)'}}> trial / ₹4,999/mo</span></span>
            <p style={{ fontSize: '0.85rem', color: 'var(--ink-3)', lineHeight: 1.5, marginBottom: '16px', flex: 1 }}>{t('healthWellnessExt.elderlyCareDesc')}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px' }}>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Consistent Physio</span>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>WhatsApp Video Reports</span>
              <span style={{ fontSize: '0.72rem', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', color: 'var(--ink-2)', padding: '3px 8px', borderRadius: '6px' }}>Fall Risk & TENS</span>
            </div>
            <Link to="/customer/health-demo?type=elderly" className="btn-primary" style={{ width: '100%', textAlign: 'center', textDecoration: 'none', display: 'inline-block', boxSizing: 'border-box' }}>
              Consult & Subscribe
            </Link>
          </div>
        </div>

        <PdfViewerModal 
 isOpen={pdfModalOpen} 
 onClose={() => setPdfModalOpen(false)} 
 fileName="Lab_Report.pdf" 
 pdfContent={
 <div style={{ padding: '20px', background: 'var(--bg-page)', border: '1px solid var(--glass-edge)', borderRadius: '8px' }}>
 <h3 style={{ borderBottom: '2px solid var(--glass-edge)', paddingBottom: '10px' }}>Clinical Laboratory Report</h3>
 <p><strong>Patient Name:</strong> Guest User</p>
 <p><strong>Test Package:</strong> {labPackage === 'full-body' ? 'Comprehensive Full Body Checkup' : labPackage === 'diabetic' ? 'Advanced Diabetic Profile' : 'Cardiac Health Screening'}</p>
 <p><strong>Collection Mode:</strong> Home Sample Collection</p>
 
 <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '20px' }}>
 <thead>
 <tr style={{ background: 'var(--glass-edge)', textAlign: 'left' }}>
 <th style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>Test Parameter</th>
 <th style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>Result</th>
 <th style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>Normal Range</th>
 </tr>
 </thead>
 <tbody>
 <tr>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>Fasting Blood Sugar</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)', fontWeight: 'bold' }}>98 mg/dL</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>70 - 100 mg/dL</td>
 </tr>
 <tr>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>Total Cholesterol</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)', fontWeight: 'bold', color: 'orange' }}>210 mg/dL</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>{"< 200 mg/dL"}</td>
 </tr>
 <tr>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>Hemoglobin (Hb)</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)', fontWeight: 'bold' }}>14.2 g/dL</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>13.8 - 17.2 g/dL</td>
 </tr>
 <tr>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>Vitamin D (25-OH)</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)', fontWeight: 'bold', color: 'red' }}>18 ng/mL</td>
 <td style={{ padding: '8px', border: '1px solid var(--glass-edge)' }}>30 - 100 ng/mL</td>
 </tr>
 </tbody>
 </table>
 
 <p style={{ marginTop: '20px', fontSize: '0.8rem', color: 'var(--ink-2)' }}>
 * Please consult with your physician for clinical correlation and diagnosis. This report is electronically generated and requires no physical signature.
 </p>
 </div>
 }
 />
 </div>
 );
};

export default HealthWellnessHub;
