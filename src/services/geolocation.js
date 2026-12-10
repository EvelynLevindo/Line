import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

/**
 * Serviço de geolocalização híbrida (Capacitor nativo + Web Fallback).
 * Privacidade estrita: coordenadas existem apenas em memória durante o uso do mapa.
 */
export const geolocationService = {
  watchCurrentPosition: (onSuccess, onError, options = {}) => {
    const watchOptions = {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 15000,
      ...options
    };

    if (Capacitor.isNativePlatform()) {
      let isCancelled = false;
      let nativeWatchId = null;

      const startNativeWatch = async () => {
        try {
          let perm = await Geolocation.checkPermissions();
          if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
            perm = await Geolocation.requestPermissions();
          }

          if (isCancelled) return;

          if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
            onError({
              code: 1,
              message: 'Permissão de localização foi recusada no aparelho. Você pode digitar sua cidade ou bairro abaixo.'
            });
            return;
          }

          const id = await Geolocation.watchPosition(watchOptions, (position, err) => {
            if (isCancelled) return;
            if (err) {
              const msg = String(err.message || err).toLowerCase();
              const isDenied = msg.includes('denied') || msg.includes('permission');
              onError({
                code: isDenied ? 1 : 2,
                message: isDenied
                  ? 'Permissão de localização foi recusada no aparelho. Você pode digitar sua cidade ou bairro abaixo.'
                  : 'Não foi possível obter sinal de GPS no momento. Você pode digitar sua cidade ou bairro abaixo.'
              });
              return;
            }
            if (position?.coords) {
              onSuccess(position);
            }
          });

          if (isCancelled) {
            Geolocation.clearWatch({ id }).catch(() => {});
          } else {
            nativeWatchId = id;
          }
        } catch (err) {
          if (isCancelled) return;
          const msg = String(err?.message || err || '').toLowerCase();
          const isDenied = msg.includes('denied') || msg.includes('permission');
          onError({
            code: isDenied ? 1 : 2,
            message: isDenied
              ? 'Permissão de localização foi recusada. Você pode digitar sua cidade ou bairro abaixo.'
              : 'Ative o GPS do aparelho ou digite sua cidade ou bairro abaixo.'
          });
        }
      };

      startNativeWatch();

      return () => {
        isCancelled = true;
        if (nativeWatchId !== null) {
          Geolocation.clearWatch({ id: nativeWatchId }).catch(() => {});
          nativeWatchId = null;
        }
      };
    }

    // Fallback Web (navigator.geolocation)
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onError({
        code: 0,
        message: 'Geolocalização não é suportada por este navegador.'
      });
      return () => {};
    }

    const webWatchId = navigator.geolocation.watchPosition(
      onSuccess,
      (err) => {
        if (err.code === 1) {
          onError({
            code: 1,
            message: 'Permissão de localização foi recusada. Você pode digitar sua cidade ou bairro abaixo.'
          });
        } else {
          onError({
            code: err.code || 2,
            message: 'Não foi possível obter sinal de GPS no momento. Você pode digitar sua cidade ou bairro abaixo.'
          });
        }
      },
      watchOptions
    );

    return () => {
      navigator.geolocation.clearWatch(webWatchId);
    };
  }
};
