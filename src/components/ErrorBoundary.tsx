import { Component, ReactNode, ErrorInfo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, Palette, spacing, fontSize, radius as borderRadius } from '../theme';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.props.onError?.(error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return <ErrorFallback error={this.state.error} onRetry={this.handleRetry} />;
    }

    return this.props.children;
  }
}

function ErrorFallback({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  const { c } = useTheme();
  const styles = createStyles(c);
  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <Ionicons name="warning-outline" size={48} color={c.danger} />
        <Text accessibilityRole="header" style={styles.title}>
          页面暂时无法显示
        </Text>
        <Text selectable style={styles.message}>
          {error?.message || '请重试打开页面'}
        </Text>
        <TouchableOpacity accessibilityRole="button" style={styles.button} onPress={onRetry}>
          <Text style={styles.buttonText}>重试</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
const createStyles = (c: Palette) =>
  StyleSheet.create({
    container: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: c.bg,
      padding: spacing.lg,
    },
    content: {
      alignItems: 'center',
      maxWidth: 320,
    },
    title: {
      fontSize: fontSize.xxl,
      fontWeight: '600',
      color: c.text,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },
    message: {
      fontSize: fontSize.md,
      color: c.textSecondary,
      textAlign: 'center',
      marginBottom: spacing.xl,
    },
    button: {
      minHeight: 44,
      backgroundColor: c.primary,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.md,
      borderRadius: borderRadius.md,
    },
    buttonText: {
      fontSize: fontSize.md,
      fontWeight: '600',
      color: c.onPrimary,
    },
  });
