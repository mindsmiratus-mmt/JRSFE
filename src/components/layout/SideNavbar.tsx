import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { getModulePermissions } from '@/utils/permission';
import { SALE_APPROVAL_MODULE } from '@/hooks/useSaleItemAvailability';
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  Layers,
  TrendingUp,
  UserCircle,
  FileText,
  Package,
  Store,
  Boxes,
  Tag,
  Truck,
  ClipboardList,
  ArrowLeftRight,
  CheckCircle2,
  ShoppingCart,
  ScanBarcode,
  ChevronDown,
  Settings,
  RotateCcw,
  Wrench,
  FileSpreadsheet,
  ShoppingBag,
  PackageCheck,
  TicketPercent,
  Coins,
  BarChart3,
  Mail,
  PackagePlus,
  Hash,
  ClipboardCheck,
} from 'lucide-react';

interface SubMenuItem {
  name: string;
  path: string;
  module: string;
  icon: React.ElementType;
}

interface MenuItem {
  name: string;
  path?: string;
  module?: string;
  icon: React.ElementType;
  children?: SubMenuItem[];
}

const menuItems: MenuItem[] = [
  {
    name: 'Dashboard',
    path: '/admin/dashboard',
    module: 'Dashboard',
    icon: LayoutDashboard
  },
  { 
    name: 'Customer', 
    path: '/admin/customer', 
    module: 'Customer', 
    icon: UserCircle 
  },
  {
    name: 'Admin',
    icon: Settings,
    children: [
      { name: 'User Management', path: '/admin/user', module: 'User Management', icon: Users },
      { name: 'Role Management', path: '/admin/role', module: 'Role Management', icon: ShieldCheck },
      { name: 'Category', path: '/admin/category', module: 'Category', icon: Layers },
      { name: 'Current Rate', path: '/admin/currentrate', module: 'Current Rate', icon: TrendingUp },
      { name: 'Shop', path: '/admin/shop', module: 'Shop', icon: Store },
      { name: 'Invoice Counter', path: '/admin/invoice-counter', module: 'Invoice Counter', icon: Hash },
      { name: 'Vendor', path: '/admin/vendor', module: 'Vendor', icon: Truck },
      { name: 'Email Templates', path: '/admin/email-templates', module: 'Email Templates', icon: Mail },
      { name: 'Delivery Partners', path: '/admin/delivery-partners', module: 'Delivery Partners', icon: PackageCheck },
      { name: 'Coupons', path: '/admin/coupons', module: 'Coupons', icon: TicketPercent },
    ]
  },
  {
    name: 'Stock',
    icon: Boxes,
    children: [
      { name: 'Stock', path: '/admin/stock', module: 'Stock', icon: Boxes },
      // Supplier purchase receipt (Receive Stock) uses the existing Stock module permission.
      { name: 'Receive Stock', path: '/admin/stock/receive', module: 'Stock', icon: PackagePlus },
      { name: 'Purchase Receipts', path: '/admin/purchase-receipts', module: 'Stock', icon: FileText },
      { name: 'Sale Approval', path: '/admin/sale-item-availability', module: SALE_APPROVAL_MODULE, icon: CheckCircle2 },
      { name: 'Stock Available', path: '/admin/stock-available', module: 'Stock Available', icon: CheckCircle2 },
      // { name: 'Stock Movement', path: '/admin/stock-movement', module: 'Stock Movement', icon: ArrowLeftRight },
      // Challans IN / OUT + the common register (transfers listed read-only). Same module as Stock Transfer (P1a).
      { name: 'Challans', path: '/admin/challan', module: 'Stock Transfer', icon: ClipboardCheck },
      // Old metal register (OM1). Same module as the customer wallet page, where purchases are recorded.
      { name: 'Old Metal', path: '/admin/old-metal', module: 'Customer', icon: Coins },
      { name: 'Stock Transfer', path: '/admin/stock-transfer', module: 'Stock Transfer', icon: ArrowLeftRight },
      { name: 'Stock Transfer Approval', path: '/admin/stock-transfer-approve', module: 'Stock Transfer', icon: CheckCircle2 },  
      { name: 'Stock Transfer Receive', path: '/admin/stock-transfer-receive', module: 'Stock Transfer', icon: CheckCircle2 },  
      // { name: 'Tag', path: '/admin/tag', module: 'Tag', icon: Tag },
      { name: 'Porter', path: '/admin/Porter', module: 'Porter', icon: Package }
      // { name: 'Item', path: '/admin/item', module: 'Item', icon: Package },
    ]
  },
  {
    name: 'Sale',
    icon: ShoppingCart,
    children: [
      { name: 'Counter POS', path: '/admin/pos', module: 'Sale', icon: ScanBarcode },
      { name: 'Sale', path: '/admin/sale', module: 'Sale', icon: ShoppingCart },
      { name: 'Advance Order', path: '/admin/advance-order', module: 'Advance Order', icon: ClipboardList },
      { name: 'Invoice', path: '/admin/invoice', module: 'Invoice', icon: FileText },
      { name: 'Sale Report', path: '/admin/sale-report', module: 'Sale Report', icon: FileSpreadsheet },
      { name: 'Returns', path: '/admin/return', module: 'Return', icon: RotateCcw },
      { name: 'Pending Returns', path: '/admin/return-item', module: 'Return', icon: CheckCircle2 },
      { name: 'Item Repair', path: '/admin/item-repair', module: 'Item Repair', icon: Wrench },
    ]
  },
  {
    name: 'Reports',
    icon: BarChart3,
    children: [
      { name: 'Sale Report (Itemwise)', path: '/admin/reports/sale-itemwise', module: 'Sale Report (Itemwise)', icon: Boxes },
      { name: 'Sale Report (Billwise)', path: '/admin/reports/sale-billwise', module: 'Sale Report (Billwise)', icon: FileText },
      { name: 'Purchase Report', path: '/admin/reports/purchase', module: 'Purchase Report', icon: ShoppingBag },
      { name: 'Received Report', path: '/admin/reports/received', module: 'Received Report', icon: CheckCircle2 },
      { name: 'Transfer Report', path: '/admin/reports/transfer', module: 'Transfer Report', icon: ArrowLeftRight },
      { name: 'Available Stock Report', path: '/admin/reports/available-stock', module: 'Available Stock Report', icon: PackageCheck },
      { name: 'Return Report', path: '/admin/reports/return', module: 'Return Report', icon: RotateCcw },
      { name: 'Metal Report', path: '/admin/reports/metal', module: 'Metal Report', icon: Coins },
    ]
  }
];

/** True when `pathname` is `path` itself or a page nested under it (e.g. /admin/sale/new under /admin/sale). */
const isPathUnder = (pathname: string, path: string) => {
  const p = pathname.toLowerCase();
  const base = path.toLowerCase();
  return p === base || p.startsWith(base + '/');
};

/** Name of the menu group whose child owns the current page, if any. */
const findGroupForPath = (pathname: string): string | null =>
  menuItems.find((item) => item.children?.some((child) => isPathUnder(pathname, child.path)))?.name ?? null;

interface SideNavbarProps {
  open: boolean;
  onClose: () => void;
}

export const SideNavbar = ({ open, onClose }: SideNavbarProps) => {
  const { permissions, user } = useAuth();
  const location = useLocation();

  // Accordion: at most one group is expanded. Every group starts collapsed
  // except the one that owns the current page, so the user can always see
  // where they are without the menu growing into one long list.
  const activeGroup = findGroupForPath(location.pathname);
  const [openGroup, setOpenGroup] = useState<string | null>(activeGroup);

  // Navigating to a page in another group (in-page links, back button)
  // switches the expanded group to follow it (state adjusted during render,
  // per React's "you might not need an effect" guidance).
  const [lastActiveGroup, setLastActiveGroup] = useState(activeGroup);
  if (activeGroup !== lastActiveGroup) {
    setLastActiveGroup(activeGroup);
    if (activeGroup) setOpenGroup(activeGroup);
  }

  const hasReadPermission = (moduleName?: string) => {
    if (!moduleName) return true;
    const perms = getModulePermissions(permissions, user, moduleName);
    return perms.hasRead;
  };

  const toggleDropdown = (name: string) => {
    setOpenGroup((prev) => (prev === name ? null : name));
  };

  return (
    <>
      {/* BACKDROP (mobile only) */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* SIDEBAR */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 bg-[#2b463f] text-[#e6f2ef] border-[#3d5f55]",
          "transition-all duration-300 ease-in-out flex flex-col overflow-hidden",
          // Mobile state: slide in/out (covers full screen height)
          open ? "translate-x-0 w-64 border-r" : "-translate-x-full w-64 border-r-0",
          // Desktop state: relative to flex container, sits under TopNavbar
          "lg:static lg:translate-x-0 lg:h-full",
          open ? "lg:w-64" : "lg:w-0 lg:border-r-0"
        )}
      >
        <div className="w-64 flex flex-col h-full py-4">
          {/* Hide scrollbar but keep functionality */}
          <nav className="flex-1 px-4 space-y-2 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            {menuItems.map((item) => {
              // Handle items with children (Dropdown menus)
              if (item.children) {
                const authorizedChildren = item.children.filter(
                  child => hasReadPermission(child.module)
                );

                if (authorizedChildren.length === 0) return null;

                const isOpen = openGroup === item.name;
                const isChildActive = activeGroup === item.name;

                return (
                  <div key={item.name} className="space-y-1">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleDropdown(item.name)}
                      className={cn(
                        "w-full group flex items-center justify-between px-4 py-2.5 text-sm font-medium rounded-md transition-all duration-200",
                        isChildActive && !isOpen ? "bg-[#3d5f55] text-white" : "text-[#b7d1ca] hover:bg-[#3d5f55] hover:text-[#dff5ef]"
                      )}
                    >
                      <div className="flex items-center">
                        <item.icon className="mr-3 h-5 w-5 flex-shrink-0 text-[#8fa39e] group-hover:text-[#dff5ef]" />
                        <span>{item.name}</span>
                      </div>
                      <ChevronDown
                        className={cn(
                          "h-4 w-4 transition-transform duration-200 text-[#8fa39e]",
                          isOpen ? "rotate-180" : "rotate-0"
                        )}
                      />
                    </button>

                    {/* Height animates via the 0fr→1fr grid-row trick; collapsed links are inert so Tab skips them. */}
                    <div
                      className={cn(
                        "grid transition-[grid-template-rows] duration-200 ease-in-out",
                        isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                      )}
                    >
                      <div className="overflow-hidden" inert={!isOpen}>
                      <div className="pl-6 space-y-1 mt-1">
                        {authorizedChildren.map((child) => (
                          <NavLink
                            key={child.path}
                            to={child.path}
                            onClick={() => {
                              if (window.innerWidth < 1024) onClose();
                            }}
                            className={({ isActive }) =>
                              cn(
                                "group flex items-center px-4 py-2 text-sm font-medium rounded-md transition-all duration-200",
                                isActive
                                  ? "bg-[#9fd3c7] text-[#1e2f2a] shadow-sm"
                                  : "text-[#b7d1ca] hover:bg-[#3d5f55] hover:text-[#dff5ef]"
                              )
                            }
                          >
                            {({ isActive }) => (
                              <>
                                <child.icon
                                  className={cn(
                                    "mr-3 h-4 w-4 flex-shrink-0 transition-colors",
                                    isActive
                                      ? "text-[#1e2f2a]"
                                      : "text-[#8fa39e] group-hover:text-[#dff5ef]"
                                  )}
                                />
                                <span>{child.name}</span>
                              </>
                            )}
                          </NavLink>
                        ))}
                      </div>
                      </div>
                    </div>
                  </div>
                );
              }

              // Handle single level items
              if (!item.path || !hasReadPermission(item.module)) {
                return null;
              }

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={() => {
                    if (window.innerWidth < 1024) onClose();
                  }}
                  className={({ isActive }) =>
                    cn(
                      "group flex items-center px-4 py-2.5 text-sm font-medium rounded-md transition-all duration-200",
                      isActive
                        ? "bg-[#9fd3c7] text-[#1e2f2a] shadow-sm"
                        : "text-[#b7d1ca] hover:bg-[#3d5f55] hover:text-[#dff5ef]"
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon
                        className={cn(
                          "mr-3 h-5 w-5 flex-shrink-0 transition-colors",
                          isActive
                            ? "text-[#1e2f2a]"
                            : "text-[#8fa39e] group-hover:text-[#dff5ef]"
                        )}
                      />
                      <span>{item.name}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </div>
      </aside>
    </>
  );
};