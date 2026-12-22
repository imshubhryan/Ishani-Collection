import type { ReactElement } from "react";
import { NavLink } from "react-router-dom";
import { useAppSelector } from "../../../app/hooks";
import { useStorefrontUi } from "../state/storefrontContext";
import { AppIcon } from "./AppIcon";

export function BottomNav(): ReactElement {
  const { user } = useAppSelector((state) => state.auth);
  const { cartItems, wishlistIds } = useStorefrontUi();
  const bagCount = cartItems.length;
  const savedCount = wishlistIds.length;

  return (
    <nav className="ic-bottom-nav" aria-label="Mobile quick navigation">
      <NavLink to="/" end className="ic-bottom-nav-item">
        {({ isActive }) => (
          <>
            <AppIcon name={isActive ? "home-5-fill" : "home-5-line"} size={20} />
            <span>Home</span>
          </>
        )}
      </NavLink>

      <NavLink to="/shop" className="ic-bottom-nav-item">
        {({ isActive }) => (
          <>
            <AppIcon name={isActive ? "store-2-fill" : "store-2-line"} size={20} />
            <span>Shop</span>
          </>
        )}
      </NavLink>

      <NavLink
        to="/wishlist"
        className="ic-bottom-nav-item"
        aria-label={savedCount > 0 ? `Wishlist, ${savedCount} items` : "Wishlist"}
      >
        {({ isActive }) => (
          <>
            <span className="ic-bottom-nav-icon-wrap">
              <AppIcon name={isActive ? "heart-fill" : "heart-line"} size={20} />
              {savedCount > 0 ? (
                <span className="ic-bottom-badge" aria-hidden="true">
                  {savedCount}
                </span>
              ) : null}
            </span>
            <span>Wishlist</span>
          </>
        )}
      </NavLink>

      <NavLink
        to="/cart"
        className="ic-bottom-nav-item"
        aria-label={bagCount > 0 ? `Bag, ${bagCount} items` : "Bag"}
      >
        {({ isActive }) => (
          <>
            <span className="ic-bottom-nav-icon-wrap">
              <AppIcon
                name={isActive ? "shopping-bag-3-fill" : "shopping-bag-3-line"}
                size={20}
              />
              {bagCount > 0 ? (
                <span className="ic-bottom-badge" aria-hidden="true">
                  {bagCount}
                </span>
              ) : null}
            </span>
            <span>Bag</span>
          </>
        )}
      </NavLink>

      <NavLink to={user ? "/account" : "/login"} className="ic-bottom-nav-item">
        {({ isActive }) => (
          <>
            <AppIcon name={isActive ? "user-3-fill" : "user-3-line"} size={20} />
            <span>{user ? "Account" : "Login"}</span>
          </>
        )}
      </NavLink>
    </nav>
  );
}
