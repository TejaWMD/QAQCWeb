import { useLocation, useNavigate } from 'react-router-dom';

export default function PageNotFound() {
    const location = useLocation();
    const navigate = useNavigate();
    const pageName = location.pathname.substring(1);
    
    return (
        <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-slate-50">
            <div className="max-w-md w-full">
                <div className="text-center space-y-5">
                    <div className="space-y-2">
                        <h1 className="text-6xl sm:text-7xl font-light text-slate-300">404</h1>
                        <div className="h-0.5 w-16 bg-slate-200 mx-auto"></div>
                    </div>

                    <div className="space-y-2">
                        <h2 className="text-xl sm:text-2xl font-medium text-slate-800">
                            Page Not Found
                        </h2>
                        <p className="text-sm sm:text-base text-slate-600 break-words">
                            {pageName ? (
                                <>Page <span className="font-medium text-slate-700">&ldquo;{pageName}&rdquo;</span> doesn&apos;t exist.</>
                            ) : (
                                "This page doesn't exist."
                            )}
                        </p>
                    </div>

                    <div className="pt-2">
                        <button
                            onClick={() => navigate('/')}
                            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-slate-500"
                        >
                            <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                            </svg>
                            Go Home
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}