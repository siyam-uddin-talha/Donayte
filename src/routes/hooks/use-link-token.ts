import { useLocation } from "react-router-dom";
export function useLinkToken() {
  const { hash } = useLocation();
  return hash.slice(1);
}
