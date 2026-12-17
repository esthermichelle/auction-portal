import React from 'react';
import { NavLink } from 'react-router-dom';

const groups = [
  {
    name: 'Operations',
    items: [
      ['/admin', 'Dashboard'],
      ['/admin/sessions', 'Auction sessions'],
    ],
  },
  {
    name: 'Administration',
    items: [
      ['/admin/users', 'Users'],
      ['/admin/reference-data', 'Reference data'],
      ['/admin/audit-logs', 'Audit logs'],
    ],
  },
];
export default function AdminSidebar() {
  return (
    <aside className="admin-sidebar">
      <div className="admin-sidebar-heading">
        <span className="admin-sidebar-eyebrow">Administration</span>
        <h2>Admin workspace</h2>
      </div>
      <nav aria-label="Administration navigation">
        {groups.map((group) => (
          <div key={group.name} className="admin-nav-group">
            <h3>{group.name}</h3>
            {group.items.map(([to, title]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/admin'}
                className={({ isActive }) =>
                  'admin-nav-item' + (isActive ? ' is-active' : '')
                }
              >
                {title}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}
export { AdminSidebar };
