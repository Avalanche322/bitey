/**
 * Hold-to-talk: recording runs while the mic button is held; releasing it hands the file (m4a)
 * to `onRecorded`. A tap shorter than MIN_MS is not a recording: `onTooShort` explains how.
 */
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { useCallback, useRef, useState } from 'react';
import { Alert, Linking } from 'react-native';

const MIN_MS = 600;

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

export function useVoice(onRecorded: (uri: string) => void, onTooShort: () => void) {
  const recorder = useAudioRecorder(SPEECH);
  const [recording, setRecording] = useState(false);
  // The finger may lift while permission or the audio session is still being set up.
  const held = useRef(false);
  const startedAt = useRef(0);

  const start = useCallback(async () => {
    held.current = true;
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      held.current = false;
      Alert.alert('Немає доступу до мікрофона', 'Дозвольте мікрофон у Параметрах, щоб диктувати їжу.', [
        { text: 'Скасувати', style: 'cancel' },
        { text: 'Параметри', onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    if (!held.current) {
      onTooShort();
      return;
    }
    recorder.record();
    startedAt.current = Date.now();
    setRecording(true);
  }, [onTooShort, recorder]);

  const stop = useCallback(async () => {
    held.current = false;
    if (!startedAt.current) return; // still preparing: start() sees `held` and gives up
    const ms = Date.now() - startedAt.current;
    startedAt.current = 0;
    setRecording(false);
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    if (ms < MIN_MS) onTooShort();
    else if (recorder.uri) onRecorded(recorder.uri);
  }, [onRecorded, onTooShort, recorder]);

  return { recording, start, stop };
}
