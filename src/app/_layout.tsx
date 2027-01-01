import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { initDatabase } from '@/db/database';
import { StatusBar } from 'expo-status-bar';
import { MotionProvider } from '@/components/Motion';
import { ThemeProvider, useAppTheme } from '@/constants/ThemeContext';

function Status() {
  const { theme } = useAppTheme();
  return <StatusBar style={theme.statusBarStyle} />;
}
export default function RootLayout() {
  const [dbReady, setDbReady] = useState(false);

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const startup = setTimeout(() => {
      try {
        initDatabase();
        setDbReady(true);
      } catch (error) {
        console.error('Database unavailable', error);
        setFailed(true);
      }
    }, 0);
    return () => clearTimeout(startup);
  }, [attempt]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <MotionProvider>
          <Status />
          {failed && (
            <View
              style={{
                flex: 1,
                padding: 24,
                justifyContent: 'center',
                backgroundColor: '#07080E',
                gap: 16,
              }}
            >
              <Text style={{ color: 'white', fontSize: 22 }}>Couldn’t open your journal</Text>
              <Text style={{ color: '#C1CFFF', fontSize: 16 }}>
                Check available storage and try again. Keep your app data to protect your notes.
              </Text>
              <Pressable
                accessibilityRole="button"
                style={{ padding: 16, backgroundColor: '#C1CFFF', borderRadius: 24 }}
                onPress={() => {
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }}
              >
                <Text style={{ textAlign: 'center', color: '#0A1033' }}>Try again</Text>
              </Pressable>
            </View>
          )}
          {dbReady ? (
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
            </Stack>
          ) : null}
        </MotionProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
