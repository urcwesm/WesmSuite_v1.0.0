import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

const LEFT_PANEL_STORAGE_KEY = 'urc_wesm_dash_left_panel_open_v1';

interface LeftPanelContextValue {
  leftPanelOpen: boolean;
  setLeftPanelOpen: (value: boolean | ((prev: boolean) => boolean)) => void;
}

function readInitialLeftPanelOpen(): boolean {
  try {
    const saved = localStorage.getItem(LEFT_PANEL_STORAGE_KEY);
    if (saved === 'open' || saved === 'true') return true;
    return false;
  } catch {
    return false;
  }
}

const LeftPanelContext = createContext<LeftPanelContextValue>({
  leftPanelOpen: false,
  setLeftPanelOpen: () => {},
});

export const LeftPanelProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [leftPanelOpen, setState] = useState<boolean>(() => readInitialLeftPanelOpen());

  const setLeftPanelOpen = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    setState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value;
      try {
        localStorage.setItem(LEFT_PANEL_STORAGE_KEY, next ? 'open' : 'closed');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LEFT_PANEL_STORAGE_KEY, leftPanelOpen ? 'open' : 'closed');
    } catch {
      // ignore storage errors
    }
    const handleBeforeUnload = () => {
      try {
        localStorage.setItem(LEFT_PANEL_STORAGE_KEY, leftPanelOpen ? 'open' : 'closed');
      } catch {
        // ignore storage errors
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [leftPanelOpen]);

  return (
    <LeftPanelContext.Provider value={{ leftPanelOpen, setLeftPanelOpen }}>
      {children}
    </LeftPanelContext.Provider>
  );
};

export function useLeftPanel(): LeftPanelContextValue {
  return useContext(LeftPanelContext);
}
