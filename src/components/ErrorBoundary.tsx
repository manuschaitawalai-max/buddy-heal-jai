import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิด',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, errorInfo);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-pastel-canvas flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 shadow-soft border border-sky-100 text-center space-y-4">
            <div className="text-4xl">☁️</div>
            <h2 className="font-display font-bold text-lg text-ink">
              อุ๊ย! ระบบขัดข้องชั่วคราว
            </h2>
            <p className="text-sm text-ink-muted leading-relaxed">
              ขออภัยในความไม่สะดวก ข้อมูลของคุณยังคงปลอดภัย สามารถกดปุ่มด้านล่างเพื่อรีเฟรชหน้าได้เลยค่ะ
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-sm hover:opacity-95 transition"
            >
              รีเฟรชหน้าเว็บ
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
