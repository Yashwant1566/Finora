import { useEffect, useState } from "react";

export const APP_PATH = "/app";

export function readPathname() {
  return window.location.pathname.replace(/\/+$/, "") || "/";
}

export function isAppPath(pathname) {
  return pathname === APP_PATH || pathname.startsWith(`${APP_PATH}/`);
}

export function navigate(path, { replace = false } = {}) {
  if (replace) {
    window.history.replaceState({}, "", path);
  } else {
    window.history.pushState({}, "", path);
  }
  window.dispatchEvent(new Event("popstate"));
}

export function usePathname() {
  const [pathname, setPathname] = useState(readPathname);

  useEffect(() => {
    const sync = () => setPathname(readPathname());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  return pathname;
}
