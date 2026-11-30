export function subscribeNavigation(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function getNavigation() {
  return window.location.hash;
}

export function initialNavigation() {
  return "";
}

export function readerBookId(hash: string) {
  const match = /^#read=(g-\d+|bn-\d+)$/.exec(hash);
  return match?.[1];
}
