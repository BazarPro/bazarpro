import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/** The scanner of a desk; "next seller" leads back here with it open (`state.scan`) */
export function useDeskScanner() {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!(location.state as { scan?: boolean } | null)?.scan) return;
    setOpen(true);
    void navigate(location.pathname + location.search, { replace: true, state: {} });
  }, [location, navigate]);
  return { open, setOpen };
}
