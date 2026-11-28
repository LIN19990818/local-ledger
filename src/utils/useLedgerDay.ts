import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { addDays, startOfDay } from 'date-fns';

export function useLedgerDay() {
  const [day, setDay] = useState(() => startOfDay(new Date()).getTime());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      const now = new Date();
      const today = startOfDay(now);
      setDay(today.getTime());
      timer = setTimeout(update, addDays(today, 1).getTime() - now.getTime() + 100);
    };
    update();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, []);
  return day;
}

