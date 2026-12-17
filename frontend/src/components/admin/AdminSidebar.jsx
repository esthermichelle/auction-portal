const sections = [
  {
    title: 'Auction operations',
    items: [
      { id: 'sessions', label: 'Auction sessions' },
      { id: 'approvals', label: 'Escalated approvals' },
      { id: 'defaults', label: 'Payment defaults' },
    ],
  },
  {
    title: 'Account control',
    items: [
      { id: 'verification', label: 'Bidder verification' },
      { id: 'users', label: 'User accounts' },
    ],
  },
  {
    title: 'Oversight',
    items: [
      { id: 'audit', label: 'Audit logs' },
    ],
  },
];

export default function AdminSidebar({
  activeSection,
  onSectionChange,
  availableSections = ['sessions'],
}) {
  return (
    <aside className="admin-sidebar">
      <div className="admin-sidebar-heading">
        <span className="admin-sidebar-eyebrow">
          Management console
        </span>
        <h2>Administration</h2>
      </div>

      <nav aria-label="Administration navigation">
        {sections.map((section) => (
          <div
            className="admin-nav-group"
            key={section.title}
          >
            <h3>{section.title}</h3>

            {section.items.map((item) => {
              const isActive = activeSection === item.id;
              const isAvailable = availableSections.includes(item.id);

              return (
                <button
                  key={item.id}
                  type="button"
                  className={`admin-nav-item${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  disabled={!isAvailable}
                  onClick={() => onSectionChange(item.id)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}