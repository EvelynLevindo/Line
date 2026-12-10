import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { storage } from '../services/storage';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  // Dual-layer state: NEVER alters browser URL
  const [activeLayer, setActiveLayer] = useState('public'); // 'public' | 'hidden'
  const [publicTab, setPublicTab] = useState('dashboard');  // 'dashboard' | 'calendar' | 'reminders'
  const [hiddenTab, setHiddenTab] = useState('chat');       // 'chat' | 'map' | 'forum' | 'nosim' | 'manual'
  
  // Discreet feedback notification (e.g. "Ambiente seguro & sincronizado")
  const [toastMessage, setToastMessage] = useState(null);

  // Refs para acesso instantâneo no listener nativo do botão Voltar do Android
  const activeLayerRef = useRef(activeLayer);
  const publicTabRef = useRef(publicTab);
  useEffect(() => {
    activeLayerRef.current = activeLayer;
  }, [activeLayer]);
  useEffect(() => {
    publicTabRef.current = publicTab;
  }, [publicTab]);

  const showToast = useCallback((msg, durationMs = 2500) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, durationMs);
  }, []);

  // Activate the hidden layer (Portal de Apoio a Vítimas)
  const triggerHiddenLayer = useCallback(() => {
    setActiveLayer('hidden');
    setHiddenTab('chat');
    showToast('Modo de Acolhimento Seguro ativado');
  }, [showToast]);

  // Quick Escape (Saída Rápida de Emergência)
  const quickEscape = useCallback((redirectToGoogle = false) => {
    storage.clearHiddenSession();
    setActiveLayer('public');
    setPublicTab('dashboard');
    
    if (redirectToGoogle) {
      // Clear DOM and redirect immediately
      document.body.innerHTML = '';
      window.location.replace('https://www.google.com');
    }
  }, []);

  // Omnipresent Keyboard Listener: Pressing ESC anytime while in hidden layer executes Quick Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && activeLayer === 'hidden') {
        quickEscape(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeLayer, quickEscape]);

  // Android Native Hardware/Gesture Back Button Listener (@capacitor/app)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let isDisposed = false;
    let listenerHandle = null;

    CapacitorApp.addListener('backButton', () => {
      if (activeLayerRef.current === 'hidden') {
        // Aciona Saída Rápida imediatamente para voltar ao calendário público
        quickEscape(false);
        return;
      }

      if (publicTabRef.current !== 'dashboard') {
        setPublicTab('dashboard');
        return;
      }

      // Na tela inicial pública, minimiza o app com segurança
      CapacitorApp.minimizeApp().catch(() => {});
    }).then((handle) => {
      if (isDisposed) {
        handle.remove();
      } else {
        listenerHandle = handle;
      }
    });

    return () => {
      isDisposed = true;
      if (listenerHandle) {
        listenerHandle.remove();
      }
    };
  }, [quickEscape]);

  return (
    <AppContext.Provider
      value={{
        activeLayer,
        setActiveLayer,
        publicTab,
        setPublicTab,
        hiddenTab,
        setHiddenTab,
        triggerHiddenLayer,
        quickEscape,
        toastMessage,
        showToast
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
