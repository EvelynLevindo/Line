import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import { storage } from '../services/storage';
import { dataService } from '../services/firebase';
import { notificationService } from '../services/notifications';

const CycleContext = createContext(null);

export const getLocalDateStr = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const normalizeFlow = (flow) => {
  if (!flow || typeof flow !== 'string') return 'none';
  const f = flow.trim().toLowerCase();
  if (f === 'none' || f === 'nenhum' || f === '') return 'none';
  if (f === 'light' || f === 'leve') return 'light';
  if (f === 'medium' || f === 'médio' || f === 'medio') return 'medium';
  if (f === 'heavy' || f === 'intenso') return 'heavy';
  return 'none';
};

export const hasActiveFlow = (flow) => normalizeFlow(flow) !== 'none';

export const getFlowLabel = (flow) => {
  switch (normalizeFlow(flow)) {
    case 'light': return 'Leve';
    case 'medium': return 'Médio';
    case 'heavy': return 'Intenso';
    default: return 'Nenhum';
  }
};

export function CycleProvider({ children }) {
  const { currentUser, userProfile } = useAuth();
  const uid = currentUser?.uid || 'guest';

  const [logs, setLogs] = useState({});
  const [reminders, setReminders] = useState([]);
  const hydratedLogsUidRef = useRef(null);
  const hydratedRemindersUidRef = useRef(null);

  // Selected date on calendar (defaults to local today)
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateStr());

  // Load user's data when currentUser changes
  useEffect(() => {
    let isMounted = true;
    hydratedLogsUidRef.current = null;
    hydratedRemindersUidRef.current = null;

    if (currentUser) {
      dataService.getUserCycleLogs(currentUser.uid).then(remoteLogs => {
        if (isMounted) {
          hydratedLogsUidRef.current = currentUser.uid;
          setLogs(remoteLogs || storage.getCycleLogs(currentUser.uid));
        }
      });
      dataService.getUserReminders(currentUser.uid).then(remoteReminders => {
        if (isMounted) {
          hydratedRemindersUidRef.current = currentUser.uid;
          setReminders(remoteReminders || storage.getReminders(currentUser.uid));
        }
      });
    } else {
      setLogs({});
      setReminders([]);
    }
    return () => { isMounted = false; };
  }, [currentUser]);

  // Persist logs whenever changed (only after initial hydration for this user)
  useEffect(() => {
    if (currentUser && hydratedLogsUidRef.current === currentUser.uid) {
      storage.saveCycleLogs(logs, currentUser.uid);
      dataService.saveUserCycleLogs(currentUser.uid, logs);
    }
  }, [logs, currentUser]);

  // Persist reminders whenever changed & sync native scheduled notifications
  useEffect(() => {
    if (currentUser && hydratedRemindersUidRef.current === currentUser.uid) {
      storage.saveReminders(reminders, currentUser.uid);
      dataService.saveUserReminders(currentUser.uid, reminders);
      notificationService.syncScheduledReminders(reminders);
    }
  }, [reminders, currentUser]);

  // Notification checker interval: checks scheduled reminders every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      notificationService.checkAndNotify(reminders);
    }, 30000);
    return () => clearInterval(interval);
  }, [reminders]);

  // Cycle Settings from user profile
  const cycleLength = userProfile?.cycleLength || 28;
  const periodDuration = userProfile?.periodDuration || 5;

  // Calculate most recent period start date from logs or profile
  const effectiveLastPeriodDate = useMemo(() => {
    // 1. Look for logged dates with active menstrual flow (ignores 'none' / 'nenhum' / null)
    const periodDates = Object.entries(logs)
      .filter(([_, log]) => hasActiveFlow(log?.flow))
      .map(([dateStr]) => dateStr)
      .sort();

    if (periodDates.length > 0) {
      // Find the start of the latest continuous period block
      let startIdx = periodDates.length - 1;
      while (startIdx > 0) {
        const curr = new Date(periodDates[startIdx] + 'T00:00:00');
        const prev = new Date(periodDates[startIdx - 1] + 'T00:00:00');
        const diffDays = Math.round((curr.getTime() - prev.getTime()) / 86400000);
        if (diffDays === 1) {
          startIdx--;
        } else {
          break;
        }
      }
      return periodDates[startIdx];
    }

    // 2. Fallback to onboarding last period date
    if (userProfile?.lastPeriodDate) {
      return userProfile.lastPeriodDate;
    }

    // Default: 14 days ago if not yet onboarded
    const fallback = new Date(Date.now() - 14 * 86400000);
    return getLocalDateStr(fallback);
  }, [logs, userProfile?.lastPeriodDate]);

  // Synchronized Cycle Statistics (Estilo Clue - shared by Dial & Calendar)
  const cycleStats = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let lastPeriodObj = new Date(effectiveLastPeriodDate + 'T00:00:00');
    if (isNaN(lastPeriodObj.getTime())) {
      lastPeriodObj = new Date(today.getTime() - 14 * 86400000);
    }

    const diffMs = today.getTime() - lastPeriodObj.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    
    // Day of current cycle (1-indexed)
    const currentDay = diffDays >= 0 ? (diffDays % cycleLength) + 1 : 1;
    const daysUntilNext = Math.max(0, cycleLength - currentDay);

    // Ovulation is approximately 14 days before next period
    const ovulationDay = Math.max(periodDuration + 2, cycleLength - 14);
    const fertileStart = Math.max(periodDuration + 1, ovulationDay - 4);
    const fertileEnd = Math.min(cycleLength, ovulationDay + 1);

    // Today's log (local date)
    const todayStr = getLocalDateStr(today);
    const todayLog = logs[todayStr];
    const hasTodayFlow = hasActiveFlow(todayLog?.flow);

    // Determine current phase
    let phase = 'Fase Folicular';
    let pregnancyChance = 'Baixa';

    if (hasTodayFlow || currentDay <= periodDuration) {
      phase = 'Menstruação';
      pregnancyChance = 'Mínima';
    } else if (currentDay === ovulationDay) {
      phase = 'Ovulação';
      pregnancyChance = 'Máxima (Pico Fértil)';
    } else if (currentDay >= fertileStart && currentDay <= fertileEnd) {
      phase = 'Período Fértil';
      pregnancyChance = 'Alta';
    } else if (currentDay > fertileEnd) {
      phase = 'Fase Lútea';
      pregnancyChance = 'Baixa';
    }

    // Next period prediction date
    const nextPeriodObj = new Date(today.getTime() + daysUntilNext * 86400000);
    const nextPeriodFormatted = nextPeriodObj.toLocaleDateString('pt-BR', { 
      day: 'numeric', 
      month: 'short' 
    });

    return {
      currentDay,
      cycleLength,
      periodDuration,
      phase,
      pregnancyChance,
      daysUntilNext,
      nextPeriodFormatted,
      ovulationDay,
      fertileStart,
      fertileEnd,
      lastPeriodDate: effectiveLastPeriodDate,
      hasTodayFlow
    };
  }, [effectiveLastPeriodDate, cycleLength, periodDuration, logs]);

  // Log update for a specific date
  const updateLog = useCallback((dateStr, updates) => {
    const normalizedUpdates = { ...updates };
    if ('flow' in normalizedUpdates) {
      normalizedUpdates.flow = normalizeFlow(normalizedUpdates.flow);
    }

    setLogs(prev => {
      const existing = prev[dateStr] || {
        date: dateStr,
        flow: 'none',
        mood: 'Calma',
        symptoms: [],
        notes: ''
      };
      return {
        ...prev,
        [dateStr]: {
          ...existing,
          ...normalizedUpdates
        }
      };
    });
  }, []);

  // Quick toggle symptom
  const toggleSymptom = useCallback((dateStr, symptom) => {
    setLogs(prev => {
      const existing = prev[dateStr] || {
        date: dateStr,
        flow: 'none',
        mood: 'Calma',
        symptoms: [],
        notes: ''
      };
      const current = existing.symptoms || [];
      const hasIt = current.includes(symptom);
      const nextSymptoms = hasIt ? current.filter(s => s !== symptom) : [...current, symptom];

      return {
        ...prev,
        [dateStr]: {
          ...existing,
          symptoms: nextSymptoms
        }
      };
    });
  }, []);

  // Quick set mood
  const setMood = useCallback((dateStr, mood) => {
    updateLog(dateStr, { mood });
  }, [updateLog]);

  // Quick set flow (accepts 'none', 'nenhum', null, 'light', 'medium', 'heavy', etc.)
  const setFlow = useCallback((dateStr, flow) => {
    updateLog(dateStr, { flow: normalizeFlow(flow) });
  }, [updateLog]);

  // Reminders Management
  const toggleReminder = useCallback((id) => {
    setReminders(prev =>
      prev.map(r => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  }, []);

  const addReminder = useCallback((newReminder) => {
    setReminders(prev => [
      ...prev,
      {
        ...newReminder,
        id: `rem_${Date.now()}`,
        enabled: true
      }
    ]);
  }, []);

  const deleteReminder = useCallback((id) => {
    setReminders(prev => prev.filter(r => r.id !== id));
  }, []);

  return (
    <CycleContext.Provider
      value={{
        logs,
        reminders,
        selectedDate,
        setSelectedDate,
        cycleStats,
        updateLog,
        toggleSymptom,
        setMood,
        setFlow,
        toggleReminder,
        addReminder,
        deleteReminder
      }}
    >
      {children}
    </CycleContext.Provider>
  );
}

export function useCycle() {
  const context = useContext(CycleContext);
  if (!context) {
    throw new Error('useCycle deve ser utilizado dentro de um CycleProvider');
  }
  return context;
}
