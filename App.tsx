import React, { useState, useEffect, useRef, useCallback } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { Login } from './components/Login';
import { ChatMessage, UserProfile, AppStatus, GitHubCommit, GitHubRepo, ChatSession } from './types';
import { 
  fetchCommits, 
  sendCommitMessage, 
  getChatRepos, 
  findOrCreateChatRepo, 
  createGroupRepo,
  addCollaborator,
  uploadFile, 
  getFileContent, 
  validateToken,
  sendTypingStatus,
  getPartnerTypingStatus,
  editMessage,
  searchUsers,
  sendReaction,
  acceptPendingInvitations,
  getCollaborators
} from './services/githubService';
import { summarizeConversation, suggestReply } from './services/geminiService';
import { REFRESH_INTERVAL_MS } from './constants';

const getDayLabel = (dateStr: string) => {
  const date = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  
  return date.toLocaleDateString([], { 
    weekday: 'short', 
    month: 'short', 
    day: 'numeric',
    year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined 
  });
};

const extractUrls = (text: string): string[] => {
    // Regex to match URLs starting with http/https, excluding trailing punctuation
    const urlRegex = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/g;
    const matches = text.match(urlRegex);
    return matches ? Array.from(new Set(matches)) : [];
};

const UrlPreview: React.FC<{ url: string }> = ({ url }) => {
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    useEffect(() => {
        let mounted = true;
        setLoading(true);
        setError(false);
        
        // Use microlink for easy metadata extraction without backend
        fetch(`https://api.microlink.io?url=${encodeURIComponent(url)}`)
            .then(res => res.json())
            .then(json => {
                if (mounted) {
                    if (json.status === 'success') {
                        setData(json.data);
                    } else {
                        setError(true);
                    }
                    setLoading(false);
                }
            })
            .catch(() => {
                if (mounted) {
                    setError(true);
                    setLoading(false);
                }
            });
            
        return () => { mounted = false; };
    }, [url]);

    if (error) return null; 

    if (loading) {
        return (
             <div className="mt-2 w-full max-w-sm bg-[#161b22] border border-[#30363d] rounded-lg p-3 animate-pulse">
                <div className="h-4 bg-[#30363d] rounded w-3/4 mb-2"></div>
                <div className="h-3 bg-[#30363d] rounded w-1/2"></div>
             </div>
        );
    }

    if (!data) return null;

    const { title, description, image, logo, publisher } = data;

    return (
        <a 
            href={url} 
            target="_blank" 
            rel="noopener noreferrer" 
            className="block mt-2 w-full max-w-sm bg-[#161b22] border border-[#30363d] rounded-lg overflow-hidden hover:border-git-accent hover:shadow-md transition-all group no-underline text-left"
        >
            {image && image.url && (
                <div className="h-32 w-full overflow-hidden bg-black relative">
                     <img src={image.url} alt={title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                     <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent opacity-60"></div>
                </div>
            )}
            <div className="p-3">
                <h4 className="font-bold text-sm text-gray-200 line-clamp-2 mb-1 group-hover:text-git-accent">{title || url}</h4>
                {description && <p className="text-xs text-gray-500 line-clamp-2 mb-2">{description}</p>}
                <div className="flex items-center gap-2">
                    {logo && logo.url && <img src={logo.url} className="w-4 h-4 rounded-full bg-white object-contain p-0.5" alt="" />}
                    <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider">{publisher || new URL(url).hostname}</span>
                </div>
            </div>
        </a>
    );
};

// Moved SecureImage outside to prevent re-mounting on every render
const SecureImage: React.FC<{ 
    src: string, 
    alt: string, 
    token: string, 
    repoOwner: string, 
    repoName: string,
    onPreview: (url: string) => void
}> = ({ src, alt, token, repoOwner, repoName, onPreview }) => {
    const [imgData, setImgData] = useState<string | null>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        let mounted = true;
        
        const load = async () => {
           try {
              if (!src.startsWith('http')) {
                 const data = await getFileContent(repoOwner, repoName, src, token);
                 if (mounted) {
                     if (data) setImgData(data);
                     else setError(true);
                 }
              } else {
                 if (mounted) setImgData(src);
              }
           } catch (e) {
               if (mounted) setError(true);
           }
        };
        load();
        return () => { mounted = false; };
    }, [src, repoOwner, repoName, token]);

    if (error) return (
        <div className="w-48 h-32 bg-red-900/20 border border-red-500/30 rounded-lg mt-2 flex flex-col items-center justify-center text-xs text-red-400 p-2 gap-2">
          <svg className="w-6 h-6 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
          <span>Failed to load image</span>
        </div>
    );
    
    if (!imgData) return <div className="w-48 h-32 bg-gray-800 animate-pulse rounded-lg mt-2"></div>;
    
    return (
        <img 
            src={imgData} 
            alt={alt} 
            onClick={() => imgData && onPreview(imgData)}
            className="max-w-full sm:max-w-xs max-h-60 rounded-lg border border-git-border mt-2 cursor-pointer hover:opacity-90 transition-opacity object-contain" 
            onError={() => setError(true)} 
        />
    );
};

const App: React.FC = () => {
  const [status, setStatus] = useState<AppStatus>(AppStatus.LOGIN);
  const [token, setToken] = useState<string>('');
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isAutoLoggingIn, setIsAutoLoggingIn] = useState(true);
  
  // Dashboard State
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<UserProfile[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [creatingForUser, setCreatingForUser] = useState<string | null>(null);
  const [dashboardTab, setDashboardTab] = useState<'people' | 'groups'>('people');
  
  // Mobile UI State
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');

  // Group Create State
  const [groupName, setGroupName] = useState('');
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);

  // Chat State
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  
  // Invite Member State (Inside Chat)
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteQuery, setInviteQuery] = useState('');
  const [inviteResults, setInviteResults] = useState<UserProfile[]>([]);
  const [isInvitingUser, setIsInvitingUser] = useState<string | null>(null);

  // Members List State
  const [isMembersOpen, setIsMembersOpen] = useState(false);
  const [groupMembers, setGroupMembers] = useState<UserProfile[]>([]);

  // Features
  const [summary, setSummary] = useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  
  // Refs
  const bottomRef = useRef<HTMLDivElement>(null);
  const intervalRef = useRef<number | null>(null);
  const typingIntervalRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastSuggestedShaRef = useRef<string | null>(null);

  const EMOJIS = ['👍', '👎', '❤️', '😂', '🎉', '🚀', '👀'];

  // --- Auth & Init ---

  useEffect(() => {
    const checkStoredToken = async () => {
      const storedToken = localStorage.getItem('gitchat_token');
      if (storedToken) {
        try {
          const user = await validateToken(storedToken);
          setToken(storedToken);
          setCurrentUser(user);
          setStatus(AppStatus.DASHBOARD);
          loadRepos(storedToken);
        } catch (e) {
          localStorage.removeItem('gitchat_token');
        }
      }
      setIsAutoLoggingIn(false);
    };
    checkStoredToken();
  }, []);

  const handleLogin = (userToken: string, user: UserProfile) => {
    localStorage.setItem('gitchat_token', userToken);
    setToken(userToken);
    setCurrentUser(user);
    setStatus(AppStatus.DASHBOARD);
    loadRepos(userToken);
  };

  const loadRepos = async (authToken: string) => {
    try {
      // Automatically accept any pending invitations for chat repos
      await acceptPendingInvitations(authToken);
      
      const list = await getChatRepos(authToken);
      setRepos(list);
    } catch (e) {
      console.error(e);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('gitchat_token');
    setToken('');
    setCurrentUser(null);
    setStatus(AppStatus.LOGIN);
    setMessages([]);
    setActiveSession(null);
  };

  // --- Dashboard Logic: Auto Search ---

  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
      if (userSearchQuery.trim()) {
        setIsSearching(true);
        try {
          const results = await searchUsers(userSearchQuery, token);
          setUserSearchResults(results.filter(u => u.login !== currentUser?.login));
        } catch(e) {
          console.error(e);
        } finally {
          setIsSearching(false);
        }
      } else {
        setUserSearchResults([]);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [userSearchQuery, token, currentUser]);

  const initChatWithUser = async (username: string) => {
    if (!currentUser) return;
    setCreatingForUser(username);
    try {
      const repo = await findOrCreateChatRepo(currentUser.login, username, token);
      await loadRepos(token);
      enterChat(repo.name, repo.owner.login, username);
      setUserSearchQuery('');
      setUserSearchResults([]);
    } catch (err: any) {
      alert(`Error starting chat: ${err.message}`);
    } finally {
      setCreatingForUser(null);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!currentUser || !groupName.trim()) return;
    setIsCreatingGroup(true);
    try {
        const repo = await createGroupRepo(groupName, token);
        await loadRepos(token);
        enterChat(repo.name, repo.owner.login, groupName);
        setGroupName('');
    } catch(err: any) {
        alert("Failed to create group: " + err.message);
    } finally {
        setIsCreatingGroup(false);
    }
  };

  const enterChat = (repoName: string, repoOwner: string, displayName: string) => {
    setActiveSession({
      repoName,
      repoOwner,
      partnerName: displayName,
      repoUrl: `https://github.com/${repoOwner}/${repoName}`
    });
    setMessages([]);
    setSummary(null);
    setIsModalOpen(false);
    setSuggestions([]);
    lastSuggestedShaRef.current = null;
    setPartnerTyping(false);
    setStatus(AppStatus.CHAT);
    // Reset invite state
    setIsInviteOpen(false);
    setInviteQuery('');
    setInviteResults([]);
    // Reset members state
    setIsMembersOpen(false);
    setGroupMembers([]);
  };

  const toggleMembers = async () => {
      if (isMembersOpen) {
          setIsMembersOpen(false);
          return;
      }
      
      setIsMembersOpen(true);
      if (activeSession) {
          try {
              const members = await getCollaborators(activeSession.repoOwner, activeSession.repoName, token);
              setGroupMembers(members);
          } catch(e) {
              console.error(e);
              alert("Could not load members");
          }
      }
  };

  const handleReaction = async (msg: ChatMessage, emoji: string) => {
     if (!currentUser || !activeSession) return;
     // Optimistically update logic could go here, but for now rely on re-fetch for simplicity/correctness
     const hasReacted = msg.reactions?.[emoji]?.includes(currentUser.login);
     try {
        await sendReaction(activeSession.repoOwner, activeSession.repoName, token, msg.originalSha || msg.sha, emoji, !hasReacted);
        await loadMessages();
     } catch(e) {
        console.error("Reaction failed", e);
     }
  };

  // --- Invite Member Logic (In Chat) ---

  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
        if (isInviteOpen && inviteQuery.trim()) {
            try {
                const results = await searchUsers(inviteQuery, token);
                setInviteResults(results.filter(u => u.login !== currentUser?.login));
            } catch(e) { console.error(e); }
        } else {
            setInviteResults([]);
        }
    }, 500);
    return () => clearTimeout(delayDebounceFn);
  }, [inviteQuery, isInviteOpen, token, currentUser]);

  const inviteMember = async (user: UserProfile) => {
      if (!currentUser || !activeSession) return;
      setIsInvitingUser(user.login);
      try {
          await addCollaborator(activeSession.repoOwner, activeSession.repoName, user.login, token);
          // Send system message
          await sendCommitMessage(activeSession.repoOwner, activeSession.repoName, token, `System: Added ${user.login} to the chat.`);
          alert(`Invited ${user.login}! They need to accept the email invitation.`);
          setIsInviteOpen(false);
          setInviteQuery('');
      } catch(e: any) {
          alert("Failed to invite: " + e.message);
      } finally {
          setIsInvitingUser(null);
      }
  };

  // --- Chat Logic ---

  const loadMessages = useCallback(async () => {
    if (!activeSession || !token || !currentUser) return;
    try {
      const commits = await fetchCommits(activeSession.repoOwner, activeSession.repoName, token);
      
      const rawCommits = [...commits].reverse(); 
      const messageMap = new Map<string, ChatMessage>();

      rawCommits.forEach(c => {
        const msg = c.commit.message;
        if (msg.startsWith('Update typing status')) return;

        if (msg.startsWith('ACTION:DELETE|')) {
           const targetSha = msg.split('|')[1]?.trim();
           if(targetSha) messageMap.delete(targetSha);
           return;
        }

        if (msg.startsWith('ACTION:EDIT|')) {
           const parts = msg.split('|');
           if (parts.length >= 3) {
             const targetSha = parts[1];
             const newText = parts.slice(2).join('|');
             if (messageMap.has(targetSha)) {
                const existing = messageMap.get(targetSha)!;
                messageMap.set(targetSha, { ...existing, message: newText, isEdited: true });
             }
           }
           return;
        }

        if (msg.startsWith('ACTION:REACT|')) {
            const parts = msg.split('|');
            if (parts.length >= 3) {
                const targetSha = parts[1];
                const emoji = parts[2];
                if (messageMap.has(targetSha)) {
                    const m = messageMap.get(targetSha)!;
                    if (!m.reactions) m.reactions = {};
                    if (!m.reactions[emoji]) m.reactions[emoji] = [];
                    if (!m.reactions[emoji].includes(c.author?.login || 'unknown')) {
                        m.reactions[emoji].push(c.author?.login || 'unknown');
                    }
                }
            }
            return;
        }

        if (msg.startsWith('ACTION:UNREACT|')) {
            const parts = msg.split('|');
            if (parts.length >= 3) {
                const targetSha = parts[1];
                const emoji = parts[2];
                if (messageMap.has(targetSha)) {
                    const m = messageMap.get(targetSha)!;
                    if (m.reactions && m.reactions[emoji]) {
                        m.reactions[emoji] = m.reactions[emoji].filter(u => u !== (c.author?.login || 'unknown'));
                        if (m.reactions[emoji].length === 0) delete m.reactions[emoji];
                    }
                }
            }
            return;
        }

        messageMap.set(c.sha, {
           sha: c.sha,
           originalSha: c.sha,
           message: msg,
           author: {
             name: c.commit.author.name,
             email: c.commit.author.email,
             date: c.commit.author.date,
             avatarUrl: c.author?.avatar_url,
           },
           reactions: {}
        });
      });

      const finalMessages = Array.from(messageMap.values());
      setMessages(finalMessages);
      
    } catch (error) {
      console.error("Polling error", error);
    }
  }, [activeSession, token, currentUser]);

  const checkTyping = useCallback(async () => {
    if (!activeSession || !token || !currentUser) return;
    if (!activeSession.repoName.includes('group')) {
        const isTyping = await getPartnerTypingStatus(activeSession.repoOwner, activeSession.repoName, activeSession.partnerName, token);
        setPartnerTyping(isTyping);
    }
  }, [activeSession, token, currentUser]);

  useEffect(() => {
    if (status === AppStatus.CHAT) {
      loadMessages();
      checkTyping();
      intervalRef.current = window.setInterval(loadMessages, REFRESH_INTERVAL_MS);
      typingIntervalRef.current = window.setInterval(checkTyping, 10000);
    }
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
      if (typingIntervalRef.current) window.clearInterval(typingIntervalRef.current);
    };
  }, [status, loadMessages, checkTyping]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, partnerTyping]);

  useEffect(() => {
    if (messages.length > 0 && !isSending && status === AppStatus.CHAT && currentUser) {
       const lastMsg = messages[messages.length - 1];
       // Check if message is from current user
       const isMe = lastMsg.author.name === currentUser.name || lastMsg.author.name === currentUser.login;
       
       // Skip suggestions if the last message is from the current user
       if (isMe) {
           setSuggestions([]);
           return;
       }
       
       // Prevent duplicate API calls for the same message
       if (lastSuggestedShaRef.current === lastMsg.sha) return;
       
       lastSuggestedShaRef.current = lastMsg.sha;

       setIsSuggesting(true);
       suggestReply(messages).then(suggs => {
          setSuggestions(suggs);
          setIsSuggesting(false);
       });
    }
 }, [messages.length, isSending, status, currentUser]);

  // --- Interaction ---

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputValue(e.target.value);
    if (currentUser && activeSession && e.target.value.length > 0) {
       sendTypingStatus(activeSession.repoOwner, activeSession.repoName, currentUser.login, token);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputValue.trim() || !activeSession || !currentUser || isSending) return;

    setIsSending(true);
    try {
      if (editingMessage) {
        await editMessage(activeSession.repoOwner, activeSession.repoName, token, editingMessage.originalSha || editingMessage.sha, inputValue);
        setEditingMessage(null);
      } else {
        await sendCommitMessage(activeSession.repoOwner, activeSession.repoName, token, inputValue);
      }
      setInputValue('');
      await loadMessages();
    } catch (error) {
      alert("Failed: " + error);
    } finally {
      setIsSending(false);
    }
  };

  const startEdit = (msg: ChatMessage) => {
    setEditingMessage(msg);
    setInputValue(msg.message);
  };

  const cancelEdit = () => {
    setEditingMessage(null);
    setInputValue('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || !activeSession || !currentUser) return;
      if (file.size > 10 * 1024 * 1024) {
          alert("File too large. Max 10MB.");
          return;
      }
      
      setIsSending(true);
      try {
          const path = await uploadFile(activeSession.repoOwner, activeSession.repoName, token, file);
          setInputValue(prev => prev + (prev ? '\n' : '') + `![image](${path})`);
      } catch (err: any) {
          alert("Upload failed: " + err.message);
      } finally {
          setIsSending(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
      }
  };

  const handleSummarize = async () => {
    if (!messages.length) return;
    setIsSummarizing(true);
    const result = await summarizeConversation(messages);
    setSummary(result);
    setIsSummarizing(false);
    setIsModalOpen(true);
  };

  // --- Render Components ---

  const renderMessageContent = (text: string) => {
      const parts = text.split(/(!\[.*?\]\(.*?\))/g);
      return (
        <div className="whitespace-pre-wrap">
           {parts.map((part, i) => {
               const imgMatch = part.match(/!\[(.*?)\]\((.*?)\)/);
               if (imgMatch && activeSession) {
                   return <SecureImage 
                     key={i} 
                     src={imgMatch[2]} 
                     alt={imgMatch[1]} 
                     token={token}
                     repoOwner={activeSession.repoOwner}
                     repoName={activeSession.repoName}
                     onPreview={setPreviewImage}
                   />;
               }
               return <span key={i}>{part}</span>;
           })}
        </div>
      );
  };

  // --- Views ---

  if (isAutoLoggingIn) return <div className="flex h-screen items-center justify-center bg-git-dark text-white animate-pulse">Loading...</div>;
  if (status === AppStatus.LOGIN) return <Login onLogin={handleLogin} />;
  
  if (status === AppStatus.DASHBOARD) {
    return (
      <div className="flex h-screen bg-[#0d1117] text-gray-300 overflow-hidden font-sans">
        {/* Sidebar - Toggled on mobile via 'mobileView' */}
        <div className={`${mobileView === 'list' ? 'flex' : 'hidden'} lg:flex w-full lg:w-[350px] border-r border-[#30363d] flex-col bg-[#010409]`}>
          <div className="p-4 border-b border-[#30363d] flex justify-between items-center sticky top-0 bg-[#010409] z-10">
             <div className="flex items-center gap-3">
               <img src={currentUser?.avatar_url} className="w-10 h-10 rounded-full border border-[#30363d] shadow-sm" />
               <div>
                  <h2 className="font-bold text-white text-sm tracking-tight">{currentUser?.login}</h2>
                  <div className="flex items-center text-[10px] text-green-400 font-medium uppercase tracking-wide">
                     <span className="w-1.5 h-1.5 bg-green-500 rounded-full mr-1.5 animate-pulse"></span>
                     Online
                  </div>
               </div>
             </div>
             <div className="flex gap-2">
                 {/* Mobile only button to add chat */}
                 <button onClick={() => setMobileView('detail')} className="lg:hidden text-gray-500 hover:text-git-accent p-2 rounded-lg hover:bg-[#21262d]">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                 </button>
                 <button onClick={handleLogout} className="text-gray-500 hover:text-red-400 transition-colors p-2 rounded-lg hover:bg-[#21262d]" title="Logout">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg>
                 </button>
             </div>
          </div>
  
          <div className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
             <div className="flex justify-between items-center px-2 mb-2">
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Messages</h3>
                <button onClick={() => loadRepos(token)} className="text-xs text-git-accent hover:text-white transition-colors">Refresh</button>
             </div>
             
             {repos.map((repo, idx) => {
                let displayName = '';
                let isGroup = false;
                if (repo.name.includes('gitchat-group-')) {
                    const raw = repo.name.replace('gitchat-group-', '');
                    displayName = raw.substring(0, raw.lastIndexOf('-')) || raw; 
                    isGroup = true;
                } else {
                    const rawName = repo.name.replace('gitchat-', '');
                    const currentLower = currentUser?.login.toLowerCase() || '';
                    if (rawName.startsWith(currentLower + '-')) {
                        displayName = rawName.substring(currentLower.length + 1);
                    } else if (rawName.endsWith('-' + currentLower)) {
                        displayName = rawName.substring(0, rawName.length - currentLower.length - 1);
                    } else {
                        displayName = 'Unknown';
                    }
                }

                return (
                  <button 
                    key={repo.name} 
                    onClick={() => enterChat(repo.name, repo.owner.login, displayName)} 
                    className="w-full text-left flex items-center p-3 rounded-xl hover:bg-[#161b22] border border-transparent hover:border-[#30363d] transition-all duration-200 group animate-fade-in-up"
                    style={{ animationDelay: `${idx * 50}ms` }}
                  >
                     <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold mr-3 shadow-inner overflow-hidden flex-shrink-0 relative ${isGroup ? 'bg-indigo-500/20 text-indigo-400' : 'bg-git-green/10 text-git-green'}`}>
                        {isGroup ? '#' : displayName.charAt(0).toUpperCase()}
                        {!isGroup && displayName !== 'Unknown' && (
                            <img 
                                src={`https://github.com/${displayName}.png`} 
                                alt="" 
                                className="absolute inset-0 w-full h-full object-cover"
                                onError={(e) => e.currentTarget.style.display = 'none'}
                            />
                        )}
                     </div>
                     <div className="flex-1 min-w-0">
                        <h4 className="text-sm font-semibold text-white truncate group-hover:text-git-accent transition-colors">{displayName}</h4>
                        <p className="text-xs text-gray-500 truncate">View conversation</p>
                     </div>
                     <svg className="w-4 h-4 text-gray-600 group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                  </button>
                )
             })}
             
             {repos.length === 0 && (
                <div className="flex flex-col items-center justify-center h-40 text-gray-500 text-center px-4 animate-fade-in-up">
                    <p className="text-sm">No chats yet.</p>
                    <p className="text-xs mt-1">Start a conversation from the panel.</p>
                </div>
             )}
          </div>
        </div>
  
        {/* Main Area - Toggled on mobile via 'mobileView' */}
        <div className={`${mobileView === 'detail' ? 'flex' : 'hidden'} lg:flex flex-1 flex-col bg-[#0d1117] relative`}>
            {/* Mobile Header for Main Area */}
            <div className="lg:hidden p-4 border-b border-[#30363d] flex items-center">
                <button onClick={() => setMobileView('list')} className="text-gray-400 flex items-center gap-2">
                   <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                   Back
                </button>
            </div>

            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <div className="absolute top-[-20%] right-[-10%] w-[600px] h-[600px] bg-blue-500/5 rounded-full blur-[120px]"></div>
              <div className="absolute bottom-[-10%] left-[-10%] w-[500px] h-[500px] bg-purple-500/5 rounded-full blur-[100px]"></div>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center p-6 lg:p-12 z-10 w-full max-w-2xl mx-auto">
               <div className="text-center mb-10 animate-fade-in-up">
                  <h1 className="text-3xl lg:text-4xl font-extrabold text-white mb-3 tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-500">
                    GitChat
                  </h1>
                  <p className="text-base lg:text-lg font-semibold bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-500">Secure, serverless messaging powered by GitHub.</p>
               </div>

               <div className="w-full bg-[#161b22]/80 backdrop-blur-md border border-[#30363d] rounded-2xl p-1 shadow-2xl animate-fade-in-up delay-100">
                  <div className="flex p-1 mb-6 bg-[#0d1117] rounded-xl border border-[#30363d]">
                     <button 
                        onClick={() => setDashboardTab('people')} 
                        className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 ${dashboardTab === 'people' ? 'bg-[#21262d] text-white shadow-md' : 'text-gray-500 hover:text-gray-300'}`}
                     >
                        Find People
                     </button>
                     <button 
                        onClick={() => setDashboardTab('groups')} 
                        className={`flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 ${dashboardTab === 'groups' ? 'bg-[#21262d] text-white shadow-md' : 'text-gray-500 hover:text-gray-300'}`}
                     >
                        Create Group
                     </button>
                  </div>

                  <div className="px-6 pb-6">
                      {dashboardTab === 'people' ? (
                          <div className="animate-in fade-in slide-in-from-left-4 duration-300">
                              <div className="relative mb-4">
                                  <svg className="absolute left-3 top-3.5 w-5 h-5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                                  <input 
                                    type="text" 
                                    value={userSearchQuery} 
                                    onChange={(e) => setUserSearchQuery(e.target.value)} 
                                    placeholder="Search by GitHub username..." 
                                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl pl-10 pr-4 py-3 text-white focus:border-git-accent focus:ring-1 focus:ring-git-accent focus:outline-none transition-all" 
                                  />
                                  {isSearching && (
                                      <div className="absolute right-3 top-3.5">
                                          <div className="w-5 h-5 border-2 border-git-accent border-t-transparent rounded-full animate-spin"></div>
                                      </div>
                                  )}
                              </div>
                              
                              <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                                {userSearchResults.length > 0 ? (
                                    userSearchResults.map((user, idx) => (
                                        <div key={user.login} className="flex items-center justify-between p-3 bg-[#0d1117] border border-[#30363d] rounded-xl hover:border-git-accent transition-colors animate-fade-in-up" style={{ animationDelay: `${idx * 50}ms` }}>
                                            <div className="flex items-center space-x-3">
                                                <img src={user.avatar_url} alt={user.login} className="w-10 h-10 rounded-full border border-[#30363d]" />
                                                <span className="font-bold text-white">{user.login}</span>
                                            </div>
                                            <button 
                                                onClick={() => initChatWithUser(user.login)}
                                                disabled={creatingForUser !== null}
                                                className={`text-xs font-semibold px-4 py-2 rounded-lg transition-all ${creatingForUser === user.login ? 'bg-gray-700 text-gray-400' : 'bg-git-green text-white hover:bg-green-600 shadow-lg shadow-green-900/20'}`}
                                            >
                                                {creatingForUser === user.login ? 'Inviting...' : 'Chat'}
                                            </button>
                                        </div>
                                    ))
                                ) : (
                                    userSearchQuery && !isSearching && <div className="text-center text-gray-500 py-4 text-sm">No users found.</div>
                                )}
                              </div>
                          </div>
                      ) : (
                          <div className="animate-in fade-in slide-in-from-right-4 duration-300">
                             <form onSubmit={handleCreateGroup} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-bold text-gray-500 uppercase mb-2">Group Name</label>
                                    <input 
                                    type="text" 
                                    value={groupName}
                                    onChange={(e) => setGroupName(e.target.value)}
                                    placeholder="e.g. Project Alpha"
                                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-4 py-3 text-white focus:border-git-accent focus:ring-1 focus:ring-git-accent focus:outline-none transition-all"
                                    />
                                </div>
                                <button type="submit" disabled={isCreatingGroup || !groupName} className="w-full bg-git-accent hover:bg-blue-600 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-blue-900/20 disabled:opacity-50 disabled:shadow-none">
                                    {isCreatingGroup ? 'Creating Group...' : 'Create Group Chat'}
                                </button>
                             </form>
                          </div>
                      )}
                  </div>
               </div>
            </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-[#0d1117] text-gray-300">
      {/* Header */}
      <header className="flex-none h-16 border-b border-[#30363d] bg-[#161b22]/90 backdrop-blur-sm flex items-center justify-between px-6 z-20 shadow-sm">
        <div className="flex items-center space-x-4">
          <button 
             onClick={() => {
                 setStatus(AppStatus.DASHBOARD);
                 setMobileView('list');
             }} 
             className="text-gray-400 hover:text-white transition-colors flex items-center gap-1 group"
          >
            <svg className="w-5 h-5 transform group-hover:-translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
            <span className="text-sm font-medium">Back</span>
          </button>
          <div className="h-6 w-px bg-[#30363d]"></div>
          <div>
            <h1 className="text-white font-bold text-lg leading-tight flex items-center gap-2">
                {activeSession?.partnerName}
            </h1>
            <div className="text-xs text-gray-500 font-mono opacity-70">{activeSession?.repoName}</div>
          </div>
        </div>
        <div className="flex items-center space-x-3">
            <div className="relative">
                <button 
                    onClick={toggleMembers}
                    className={`p-2 rounded-lg transition-colors ${isMembersOpen ? 'bg-[#21262d] text-white' : 'text-gray-400 hover:text-white hover:bg-[#21262d]'}`}
                    title="View Members"
                >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
                </button>
                {isMembersOpen && (
                    <div className="absolute right-0 top-full mt-2 w-64 bg-[#161b22] border border-[#30363d] rounded-xl shadow-2xl p-4 z-50 animate-fade-in-up">
                        <h3 className="text-sm font-bold text-white mb-3 flex items-center justify-between">
                            <span>Members</span>
                            <span className="text-xs bg-gray-700 px-2 py-0.5 rounded-full text-gray-300">{groupMembers.length}</span>
                        </h3>
                        <div className="max-h-60 overflow-y-auto space-y-2 custom-scrollbar">
                            {groupMembers.map(m => (
                                <div key={m.login} className="flex items-center gap-3 p-2 hover:bg-[#0d1117] rounded-lg transition-colors">
                                    <img src={m.avatar_url} className="w-8 h-8 rounded-full border border-[#30363d]" />
                                    <div className="overflow-hidden">
                                        <div className="text-sm text-gray-200 font-medium truncate">{m.login}</div>
                                        {m.login === currentUser?.login && <div className="text-[10px] text-git-green">You</div>}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            <div className="relative">
                <button 
                    onClick={() => setIsInviteOpen(!isInviteOpen)} 
                    className="p-2 text-gray-400 hover:text-white hover:bg-[#21262d] rounded-lg transition-colors"
                    title="Add Member"
                >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" /></svg>
                </button>
                {isInviteOpen && (
                    <div className="absolute right-0 top-full mt-2 w-72 bg-[#161b22] border border-[#30363d] rounded-xl shadow-2xl p-4 z-50 animate-fade-in-up">
                        <h3 className="text-sm font-bold text-white mb-3">Add to this chat</h3>
                        <input 
                            type="text" 
                            value={inviteQuery} 
                            onChange={(e) => setInviteQuery(e.target.value)}
                            placeholder="Search username..."
                            className="w-full bg-[#0d1117] border border-[#30363d] rounded-lg px-3 py-2 text-sm text-white mb-2 focus:border-git-accent focus:outline-none"
                            autoFocus
                        />
                        <div className="max-h-48 overflow-y-auto space-y-1 custom-scrollbar">
                            {inviteResults.map(user => (
                                <div key={user.login} className="flex justify-between items-center p-2 hover:bg-[#0d1117] rounded-lg transition-colors cursor-pointer group">
                                    <div className="flex items-center gap-2 overflow-hidden">
                                        <img src={user.avatar_url} className="w-6 h-6 rounded-full" />
                                        <span className="text-sm text-gray-300 font-medium group-hover:text-white">{user.login}</span>
                                    </div>
                                    <button 
                                        onClick={() => inviteMember(user)}
                                        disabled={isInvitingUser === user.login}
                                        className="text-xs bg-git-green text-white px-2 py-1 rounded hover:bg-green-600 disabled:opacity-50 transition-colors"
                                    >
                                        {isInvitingUser === user.login ? '...' : 'Add'}
                                    </button>
                                </div>
                            ))}
                            {inviteQuery && inviteResults.length === 0 && <div className="text-xs text-gray-500 text-center p-2">No users found</div>}
                        </div>
                    </div>
                )}
            </div>

            <button onClick={handleSummarize} disabled={isSummarizing || messages.length === 0} className="p-2 text-gray-400 hover:text-git-accent hover:bg-[#21262d] rounded-lg transition-colors" title="Summarize with AI">
               {isSummarizing ? <div className="w-5 h-5 border-2 border-git-accent border-t-transparent rounded-full animate-spin"></div> : <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>}
            </button>
        </div>
      </header>

      {/* Main Chat */}
      <main className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar bg-[#0d1117]">
        {messages.map((msg, index) => {
          const isMe = msg.author.name === currentUser?.name || msg.author.name === currentUser?.login;
          const isSystem = msg.message.startsWith('System:');
          const dateObj = new Date(msg.author.date);
          const date = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          
          const prevMsg = index > 0 ? messages[index - 1] : null;
          const prevDate = prevMsg ? new Date(prevMsg.author.date) : null;
          const showDateSeparator = !prevDate || dateObj.toDateString() !== prevDate.toDateString();
          
          const urls = extractUrls(msg.message);

          const separator = showDateSeparator ? (
              <div className="flex justify-center my-6 animate-fade-in-up">
                  <span className="text-[11px] font-bold text-gray-500 bg-[#161b22] border border-[#30363d] px-3 py-1 rounded-full shadow-sm uppercase tracking-wide">
                      {getDayLabel(msg.author.date)}
                  </span>
              </div>
          ) : null;
          
          if (isSystem) {
              return (
                  <React.Fragment key={msg.sha}>
                      {separator}
                      <div className="flex justify-center my-4 animate-fade-in-up">
                          <span className="text-xs text-gray-500 bg-[#30363d]/30 border border-[#30363d]/50 px-4 py-1.5 rounded-full backdrop-blur-sm">{msg.message}</span>
                      </div>
                  </React.Fragment>
              )
          }

          return (
            <React.Fragment key={msg.sha}>
               {separator}
               <div className={`flex ${isMe ? 'justify-end' : 'justify-start'} group animate-fade-in-up`}>
                  <div className={`max-w-[80%] lg:max-w-[60%] flex ${isMe ? 'flex-row-reverse' : 'flex-row'} items-end gap-3`}>
                      <div className="w-8 h-8 rounded-full bg-[#30363d] overflow-hidden flex-shrink-0 shadow-sm">
                        {msg.author.avatarUrl && <img src={msg.author.avatarUrl} className="w-full h-full object-cover" />}
                      </div>
                      <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                        <div className="flex items-center space-x-2 mb-1 px-1">
                            {isMe && (
                              <div className="opacity-0 group-hover:opacity-100 transition-opacity flex space-x-1 text-gray-500">
                                  <button onClick={() => startEdit(msg)} className="hover:text-git-accent p-1 transition-colors" title="Edit">
                                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                                  </button>
                              </div>
                            )}

                            {!isMe && <span className="text-[11px] font-bold text-gray-500">{msg.author.name}</span>}

                            <div className="relative group/emojis">
                                <button className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-yellow-400 p-1 transition-all">
                                    <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                </button>
                                {/* Adjusted Emoji Picker Position */}
                                <div className={`absolute top-full ${isMe ? 'right-0' : 'left-0'} pt-2 hidden group-hover/emojis:block z-50`}>
                                    <div className="bg-[#161b22] border border-[#30363d] rounded-full shadow-lg p-1 flex gap-1">
                                        {EMOJIS.map(emoji => (
                                            <button 
                                                key={emoji} 
                                                onClick={() => handleReaction(msg, emoji)}
                                                className="hover:scale-125 transition-transform text-sm p-1"
                                            >
                                                {emoji}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            
                            {isMe && <span className="text-[11px] font-bold text-gray-500">{msg.author.name}</span>}
                        </div>
                        <div className={`px-5 py-3 rounded-2xl text-sm leading-relaxed shadow-md relative ${isMe ? 'bg-git-accent text-white rounded-br-none' : 'bg-[#161b22] border border-[#30363d] text-gray-200 rounded-bl-none'}`}>
                            {renderMessageContent(msg.message)}
                            {urls.length > 0 && (
                                <div className="mt-2 space-y-2">
                                    {urls.map(u => <UrlPreview key={u} url={u} />)}
                                </div>
                            )}
                            {msg.isEdited && <span className="text-[10px] opacity-60 ml-2 block text-right mt-1">(edited)</span>}
                        </div>
                        
                        {/* Reactions Display */}
                        {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                                {Object.entries(msg.reactions).map(([emoji, users]) => {
                                    const userList = users as string[];
                                    return (
                                    <button 
                                        key={emoji} 
                                        onClick={() => handleReaction(msg, emoji)}
                                        className={`text-[10px] px-1.5 py-0.5 rounded-full border flex items-center gap-1 transition-colors ${userList.includes(currentUser?.login || '') ? 'bg-blue-500/20 border-blue-500/40 text-blue-200' : 'bg-[#161b22] border-[#30363d] text-gray-400 hover:bg-[#21262d]'}`}
                                        title={userList.join(', ')}
                                    >
                                        <span>{emoji}</span>
                                        <span>{userList.length}</span>
                                    </button>
                                )})}
                            </div>
                        )}

                        <span className="text-[10px] text-gray-600 mt-1 px-1">{date}</span>
                      </div>
                  </div>
               </div>
            </React.Fragment>
          );
        })}
        {partnerTyping && (
           <div className="flex justify-start animate-fade-in-up ml-11">
               <div className="bg-[#161b22] border border-[#30363d] text-gray-400 text-xs px-4 py-2 rounded-full flex items-center gap-1">
                  <span className="w-1 h-1 bg-gray-400 rounded-full animate-bounce"></span>
                  <span className="w-1 h-1 bg-gray-400 rounded-full animate-bounce delay-100"></span>
                  <span className="w-1 h-1 bg-gray-400 rounded-full animate-bounce delay-200"></span>
               </div>
           </div>
        )}
        <div ref={bottomRef} />
      </main>

      {/* Input */}
      <footer className="flex-none p-4 bg-[#161b22] border-t border-[#30363d]">
         <div className="max-w-6xl mx-auto w-full">
             {suggestions.length > 0 && !isSending && !editingMessage && (
               <div className="flex space-x-2 mb-3 overflow-x-auto pb-2 scrollbar-hide">
                  {suggestions.map((sugg, idx) => (
                     <button key={idx} onClick={() => setInputValue(sugg)} className="flex-shrink-0 bg-[#0d1117] border border-[#30363d] hover:border-git-accent text-git-accent hover:text-white text-xs px-4 py-2 rounded-full whitespace-nowrap transition-colors animate-fade-in-up" style={{ animationDelay: `${idx * 50}ms` }}>✨ {sugg}</button>
                  ))}
               </div>
            )}
            
            {editingMessage && (
               <div className="flex justify-between items-center mb-2 bg-blue-900/20 px-4 py-2 rounded-lg text-xs border border-blue-500/20 animate-fade-in-up">
                  <span className="text-blue-300 font-medium">Editing message...</span>
                  <button onClick={cancelEdit} className="text-gray-400 hover:text-white">&times;</button>
               </div>
            )}

            <form onSubmit={handleSendMessage} className="relative flex items-center gap-3">
              <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept="image/*" />
              <button type="button" onClick={() => fileInputRef.current?.click()} className="p-3 text-gray-400 hover:text-white hover:bg-[#21262d] rounded-full transition-colors">
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
              </button>
              <input
                type="text"
                value={inputValue}
                onChange={handleInputChange}
                placeholder={editingMessage ? "Edit your message..." : "Type a message..."}
                disabled={isSending}
                className="w-full bg-[#0d1117] border border-[#30363d] text-white rounded-full py-3.5 pl-6 pr-14 focus:outline-none focus:ring-2 focus:ring-git-accent/50 focus:border-git-accent transition-all placeholder-gray-600 shadow-inner"
              />
              <button type="submit" disabled={isSending || !inputValue.trim()} className={`absolute right-2 p-2 rounded-full transition-all duration-200 ${isSending ? 'bg-gray-700' : 'bg-git-green text-white hover:bg-green-600 hover:scale-105 shadow-md'}`}>
                 {isSending ? <div className="w-5 h-5 rounded-full border-2 border-white border-t-transparent animate-spin" /> : <svg className="w-5 h-5 transform rotate-90 translate-x-[1px]" fill="currentColor" viewBox="0 0 20 20"><path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" /></svg>}
              </button>
            </form>
         </div>
      </footer>

      {/* Summary Modal */}
      {isModalOpen && summary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-300">
           <div className="bg-[#161b22] border border-[#30363d] rounded-2xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col transform transition-all scale-100">
              <div className="flex justify-between items-center p-5 border-b border-[#30363d] bg-[#0d1117] rounded-t-2xl">
                 <h2 className="text-xl font-bold text-white flex items-center gap-2">
                    <span className="text-git-accent text-2xl">✨</span> Gemini Summary
                 </h2>
                 <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white p-2 rounded-full hover:bg-[#21262d] transition-colors">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                 </button>
              </div>
              <div className="p-8 overflow-y-auto markdown-body text-gray-300 custom-scrollbar">
                 <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(summary) as string) }} />
              </div>
              <div className="p-5 border-t border-[#30363d] bg-[#0d1117] rounded-b-2xl flex justify-end">
                 <button onClick={() => setIsModalOpen(false)} className="px-6 py-2.5 bg-[#21262d] hover:bg-[#30363d] text-white rounded-xl transition-colors font-medium shadow-sm">Close</button>
              </div>
           </div>
        </div>
      )}

      {/* Image Preview Modal */}
      {previewImage && (
        <div 
          className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-4 cursor-pointer"
          onClick={() => setPreviewImage(null)}
        >
          <img 
            src={previewImage} 
            className="max-w-full max-h-full object-contain rounded-lg shadow-2xl animate-in fade-in duration-200"
            alt="Preview"
          />
          <button 
             onClick={() => setPreviewImage(null)}
             className="absolute top-4 right-4 text-white hover:text-gray-300 bg-gray-800/50 p-2 rounded-full"
          >
             <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      )}
    </div>
  );
};

export default App;