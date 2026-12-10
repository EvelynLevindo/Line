import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

// Serviço Híbrido de Notificações (Capacitor Local Notifications nativo + Web Notification API)

const CHANNEL_ID = 'line_reminders';
let cachedNativePermission = 'prompt';

const toNativeNotificationId = (strId) => {
  const str = String(strId || '');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return (Math.abs(hash) % 2000000000) + 1000;
};

const ensureAndroidChannel = async () => {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'Lembretes Line',
      description: 'Alertas de autocuidado e acompanhamento diário',
      importance: 4,
      visibility: 1,
      vibration: true
    });
  } catch (err) {
    console.warn('Erro ao criar canal de notificação Android:', err);
  }
};

const getNextTriggerDate = (hour, minute) => {
  const now = new Date();
  const next = new Date();
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next;
};

export const notificationService = {
  // Verifica suporte (sempre suportado no app nativo; na web depende de window.Notification)
  isSupported: () => {
    if (Capacitor.isNativePlatform()) return true;
    return typeof window !== 'undefined' && 'Notification' in window;
  },

  // Retorna status síncrono atual (usado para estado inicial)
  getPermission: () => {
    if (Capacitor.isNativePlatform()) {
      return cachedNativePermission;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  },

  // Verifica status de permissão de forma assíncrona (ideal para app nativo)
  checkPermissionAsync: async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const res = await LocalNotifications.checkPermissions();
        cachedNativePermission = res.display === 'granted' ? 'granted' : res.display === 'denied' ? 'denied' : 'default';
        return cachedNativePermission;
      } catch (err) {
        console.warn('Erro ao checar permissão nativa de notificação:', err);
        return 'default';
      }
    }
    return notificationService.getPermission();
  },

  // Solicita permissão da usuária
  requestPermission: async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        await ensureAndroidChannel();
        const res = await LocalNotifications.requestPermissions();
        cachedNativePermission = res.display === 'granted' ? 'granted' : 'denied';
        return cachedNativePermission;
      } catch (err) {
        console.warn('Erro ao solicitar permissão nativa de notificação:', err);
        return 'denied';
      }
    }

    if (!notificationService.isSupported()) {
      return 'unsupported';
    }
    try {
      const permission = await Notification.requestPermission();
      return permission;
    } catch (err) {
      console.warn('Erro ao solicitar permissão de notificação:', err);
      return 'denied';
    }
  },

  // Dispara uma notificação imediata
  sendNotification: async (title, options = {}) => {
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await notificationService.checkPermissionAsync();
        if (perm !== 'granted') return null;
        await ensureAndroidChannel();
        return await LocalNotifications.schedule({
          notifications: [
            {
              id: Math.floor(Math.random() * 100000) + 1,
              title,
              body: options.body || 'Hora de cuidar do seu bem-estar!',
              channelId: CHANNEL_ID,
              schedule: { at: new Date(Date.now() + 300) },
              foreground: true,
              isExactNotification: false
            }
          ]
        });
      } catch (err) {
        console.warn('Erro ao enviar notificação nativa:', err);
        return null;
      }
    }

    if (!notificationService.isSupported()) return null;
    if (Notification.permission !== 'granted') return null;

    try {
      const defaultOptions = {
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        silent: false,
        ...options
      };
      return new Notification(title, defaultOptions);
    } catch (err) {
      console.warn('Erro ao disparar notificação:', err);
      return null;
    }
  },

  // Agenda notificações nativas reais no celular para os lembretes ativos
  syncScheduledReminders: async (reminders = []) => {
    if (!Capacitor.isNativePlatform()) return;

    try {
      const perm = await notificationService.checkPermissionAsync();
      if (perm !== 'granted') return;

      await ensureAndroidChannel();

      // Cancela agendamentos pendentes antigos antes de reagendar
      const pending = await LocalNotifications.getPending();
      if (pending?.notifications?.length > 0) {
        await LocalNotifications.cancel({
          notifications: pending.notifications.map(n => ({ id: n.id }))
        });
      }

      const activeReminders = (reminders || []).filter(r => r.enabled && r.time);
      if (activeReminders.length === 0) return;

      const notificationsToSchedule = activeReminders
        .map(rem => {
          const [hourStr, minStr] = rem.time.split(':');
          const hour = Number(hourStr);
          const minute = Number(minStr);
          if (isNaN(hour) || isNaN(minute)) return null;

          const nextDate = getNextTriggerDate(hour, minute);
          let schedule = { on: { hour, minute }, allowWhileIdle: true };

          if (rem.frequency === 'Semanal') {
            schedule = {
              on: { weekday: nextDate.getDay() + 1, hour, minute },
              allowWhileIdle: true
            };
          } else if (rem.frequency === 'Mensal') {
            schedule = {
              on: { day: nextDate.getDate(), hour, minute },
              allowWhileIdle: true
            };
          } else if (rem.frequency === 'Dias alternados') {
            schedule = {
              at: nextDate,
              allowWhileIdle: true
            };
          }

          return {
            id: toNativeNotificationId(rem.id),
            title: `Line 🌸: ${rem.title}`,
            body: `Lembrete agendado para às ${rem.time}. Hora de cuidar do seu bem-estar!`,
            channelId: CHANNEL_ID,
            schedule,
            foreground: true,
            isExactNotification: false
          };
        })
        .filter(Boolean);

      if (notificationsToSchedule.length > 0) {
        await LocalNotifications.schedule({ notifications: notificationsToSchedule });
      }
    } catch (err) {
      console.warn('Erro ao sincronizar notificações nativas:', err);
    }
  },

  // Verifica lembretes na Web via polling (no nativo usa agendamento nativo do OS)
  checkAndNotify: (reminders = []) => {
    if (Capacitor.isNativePlatform()) return;
    if (!notificationService.isSupported() || Notification.permission !== 'granted') {
      return;
    }

    const now = new Date();
    const currentHours = String(now.getHours()).padStart(2, '0');
    const currentMinutes = String(now.getMinutes()).padStart(2, '0');
    const currentTimeStr = `${currentHours}:${currentMinutes}`;
    const todayDateStr = now.toISOString().split('T')[0];

    reminders.forEach(rem => {
      if (!rem.enabled) return;

      const remTime = rem.time;
      if (remTime && remTime.includes(currentTimeStr)) {
        const firedKey = `line_notif_fired_${rem.id}_${todayDateStr}_${currentTimeStr}`;
        if (!sessionStorage.getItem(firedKey)) {
          notificationService.sendNotification(`Line 🌸: ${rem.title}`, {
            body: `Lembrete agendado para às ${rem.time}. Hora de cuidar do seu bem-estar!`
          });
          sessionStorage.setItem(firedKey, 'true');
        }
      }
    });
  }
};
