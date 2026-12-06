/**
 * Tap to talk: a tap starts recording, «Готово» hands the file (m4a) to `onRecorded`,
 * «Скасувати» throws it away. Recording stops by itself after MAX_SECONDS.
 */
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking } from 'react-native';
import { strings } from '@/shared/i18n';

// Whisper resamples everything to 16 kHz mono, so recording more only makes uploads bigger.
const SPEECH: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 },
};

export const MAX_SECONDS = 30;
// ✓ appears where the mic was: a double tap would stop the recording at once (0.2 s, nothing
// said). Earlier taps are ignored, and anything shorter than MIN_MS is not sent.
const GUARD_MS = 700;
const MIN_MS = 1000;

type Phase = 'idle' | 'starting' | 'recording';

export function useVoice(onRecorded: (uri: string) => void) {
  const recorder = useAudioRecorder(SPEECH);
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  // «Готово» or «Скасувати» may come while permission or the audio session is being set up.
  const wanted = useRef<'record' | 'done' | 'cancel'>('cancel');
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // The auto-stop timer outlives renders; it must call the latest callback.
  const deliver = useRef(onRecorded);
  useEffect(() => {
    deliver.current = onRecorded;
  }, [onRecorded]);

  const end = useCallback(
    async (keep: boolean) => {
      const ms = startedAt.current ? Date.now() - startedAt.current : 0;
      if (keep && ms < GUARD_MS) return; // a second tap on the mic, not «Готово»
      wanted.current = keep ? 'done' : 'cancel';
      if (!startedAt.current) return; // still preparing: start() sees `wanted` and gives up
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
      startedAt.current = 0;
      setPhase('idle');
      setSeconds(0);
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      if (keep && ms >= MIN_MS && recorder.uri) deliver.current(recorder.uri);
    },
    [recorder],
  );

  const start = useCallback(async () => {
    if (phase !== 'idle') return;
    wanted.current = 'record';
    setPhase('starting');
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setPhase('idle');
      const s = strings();
      Alert.alert(s.voice.noMic, s.voice.allowMic, [
        { text: s.common.cancel, style: 'cancel' },
        { text: s.voice.settings, onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    if (wanted.current !== 'record') {
      setPhase('idle');
      await setAudioModeAsync({ allowsRecording: false });
      return;
    }
    recorder.record();
    startedAt.current = Date.now();
    setSeconds(0);
    setPhase('recording');
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt.current) / 1000);
      setSeconds(s);
      if (s >= MAX_SECONDS) void end(true);
    }, 250);
  }, [end, phase, recorder]);

  // Leaving the screen mid-recording: stop the timer; the recorder is released by expo-audio.
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  return {
    /** Recording or getting ready to: the bar shows the recording controls. */
    active: phase !== 'idle',
    recording: phase === 'recording',
    seconds,
    start,
    done: useCallback(() => end(true), [end]),
    cancel: useCallback(() => end(false), [end]),
  };
}
