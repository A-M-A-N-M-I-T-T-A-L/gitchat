import React, { useState } from 'react';
import { UserProfile } from '../types';
import { validateToken } from '../services/githubService';

interface LoginProps {
  onLogin: (token: string, user: UserProfile) => void;
}

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [token, setToken] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [showExplanation, setShowExplanation] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const validatedUser = await validateToken(token);
      onLogin(token, validatedUser);
    } catch (err: any) {
      setError(err.message || 'Invalid Token');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-git-dark text-git-text p-4 relative overflow-hidden">
      <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-blue-500/10 rounded-full blur-[100px]" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-green-500/10 rounded-full blur-[100px]" />

      <div className="w-full max-w-md relative z-10">
        <div className="flex items-center justify-center mb-8">
          <div className="p-3 bg-git-card rounded-full shadow-2xl border border-git-border">
             <svg className="w-12 h-12 text-white" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
             </svg>
          </div>
        </div>

        <div className="bg-git-card border border-git-border rounded-xl shadow-xl p-8">
            <h1 className="text-2xl font-bold text-center text-white mb-2">GitChat</h1>
            <p className="text-sm text-center text-gray-400 mb-6">Secure, Repo-based Messaging</p>

            <form onSubmit={handleSubmit} className="space-y-4">
            <div>
                <label className="block text-xs font-semibold uppercase text-gray-500 mb-1">GitHub Access Token</label>
                <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full bg-git-dark border border-git-border rounded-lg px-3 py-2 text-white focus:border-git-accent focus:outline-none focus:ring-1 focus:ring-git-accent placeholder-gray-700"
                placeholder="ghp_..."
                required
                />
                <div className="flex justify-between items-center mt-1">
                     <a 
                       href="https://github.com/settings/tokens/new?scopes=repo,user,delete_repo&description=GitChat" 
                       target="_blank" 
                       rel="noreferrer"
                       className="text-xs text-git-accent hover:underline flex items-center font-bold"
                     >
                       Click here to get your token
                     </a>
                     <button type="button" onClick={() => setShowExplanation(!showExplanation)} className="text-xs text-gray-500 underline">
                        Why do I need this?
                     </button>
                  </div>
            </div>

            {showExplanation && (
               <div className="text-xs text-gray-400 bg-git-dark border border-git-border p-3 rounded animate-in fade-in slide-in-from-top-2">
                  <p className="mb-2"><strong>Why no "Sign in with GitHub"?</strong></p>
                  <p>
                     Standard "Sign In" buttons require a backend server to hide a "Client Secret". 
                     Since GitChat runs 100% in your browser (Serverless), we use a Personal Access Token (PAT) which is designed 
                     for serverless tools to talk to GitHub securely.
                  </p>
                  <p className="mt-2 text-git-green">
                     Don't worry! We now save your token securely on your device, so you only need to do this once.
                  </p>
               </div>
            )}

            {error && <div className="text-red-400 text-xs text-center">{error}</div>}

            <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-git-green hover:bg-green-600 text-white font-bold py-2 px-4 rounded-lg transition-colors flex justify-center items-center"
            >
                {isLoading ? 'Verifying...' : 'Sign In'}
            </button>
            </form>
        </div>
      </div>
    </div>
  );
};