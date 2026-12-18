import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
    this.handleRouteChange = this.handleRouteChange.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidMount() {
    window.addEventListener("hashchange", this.handleRouteChange);
  }

  componentWillUnmount() {
    window.removeEventListener("hashchange", this.handleRouteChange);
  }

  handleRouteChange() {
    if (this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#fdf7ef] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#ffffff] border-2 border-[#efd5b6] rounded-3xl p-7 text-center text-[#51426e] shadow-lg">
            <div className="w-14 h-14 rounded-2xl bg-[#ec532f]/15 text-[#ec532f] flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-bold mb-2">Something went wrong</h2>
            <p className="text-sm text-[#756256] mb-6 leading-relaxed">
              {this.state.error?.message || "An unexpected error occurred while rendering this page."}
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                variant="outline"
                className="rounded-full border-[#bfbcb4] text-[#51426e] hover:bg-[#efd5b6]/60 px-5"
                onClick={() => window.location.reload()}
              >
                <RefreshCw className="w-4 h-4 mr-1.5" /> Reload Page
              </Button>
              <Button
                className="rounded-full bg-[#51426e] text-white hover:bg-[#3f3257] px-5"
                onClick={() => {
                  const hash = window.location.hash || "";
                  if (!hash || hash === "#" || hash === "#/") {
                    window.location.reload();
                    return;
                  }
                  this.setState({ hasError: false, error: null });
                  window.location.hash = "#/";
                }}
              >
                Go to Dashboard
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
