import { GITHUB_API_BASE, CHAT_LOCK_FILE } from '../constants';
import { GitHubCommit, UserProfile, GitHubRepo } from '../types';

// --- Auth & User ---

export const validateToken = async (token: string): Promise<UserProfile> => {
  const response = await fetch(`${GITHUB_API_BASE}/user`, {
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  if (!response.ok) {
    throw new Error('Invalid Personal Access Token');
  }

  return response.json();
};

export const searchUsers = async (query: string, token: string): Promise<UserProfile[]> => {
  if (!query) return [];
  
  const response = await fetch(`${GITHUB_API_BASE}/search/users?q=${encodeURIComponent(query)}&per_page=5`, {
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  if (!response.ok) {
    throw new Error('Failed to search users');
  }

  const data = await response.json();
  return data.items || [];
};

// --- Repo Management ---

export const acceptPendingInvitations = async (token: string): Promise<void> => {
    try {
        const response = await fetch(`${GITHUB_API_BASE}/user/repository_invitations`, {
            headers: {
                Authorization: `token ${token}`,
                Accept: 'application/vnd.github.v3+json',
            },
        });
        
        if (!response.ok) return;
        
        const invitations = await response.json();
        
        for (const invite of invitations) {
            // Check if it is a gitchat repo
            if (invite.repository.name.startsWith('gitchat-')) {
                await fetch(`${GITHUB_API_BASE}/user/repository_invitations/${invite.id}`, {
                    method: 'PATCH',
                    headers: {
                        Authorization: `token ${token}`,
                        Accept: 'application/vnd.github.v3+json',
                    }
                });
            }
        }
    } catch (e) {
        console.error("Failed to accept invitations", e);
    }
};

export const getChatRepos = async (token: string): Promise<GitHubRepo[]> => {
  // Fetch repositories that the user has access to
  const response = await fetch(`${GITHUB_API_BASE}/user/repos?per_page=100&sort=updated`, {
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  if (!response.ok) return [];
  const repos: GitHubRepo[] = await response.json();
  
  // Filter for our app's naming convention
  return repos.filter(r => r.name.startsWith('gitchat-'));
};

export const getCollaborators = async (owner: string, repo: string, token: string): Promise<UserProfile[]> => {
  const response = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/collaborators`, {
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
    },
  });

  if (!response.ok) {
    throw new Error('Failed to fetch members');
  }

  return response.json();
};

export const addCollaborator = async (owner: string, repo: string, username: string, token: string) => {
    const response = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/collaborators/${username}`, {
        method: 'PUT',
        headers: {
            Authorization: `token ${token}`,
            Accept: 'application/vnd.github.v3+json',
        },
        body: JSON.stringify({ permission: 'push' })
    });
    if (!response.ok) {
        throw new Error(`Failed to invite ${username}`);
    }
};

export const createGroupRepo = async (groupName: string, token: string): Promise<GitHubRepo> => {
    // Sanitize group name
    const safeName = groupName.replace(/[^a-zA-Z0-9-]/g, '-').toLowerCase();
    const repoName = `gitchat-group-${safeName}-${Date.now().toString().slice(-4)}`; // Add random suffix to ensure uniqueness

    const createRes = await fetch(`${GITHUB_API_BASE}/user/repos`, {
        method: 'POST',
        headers: {
            Authorization: `token ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            name: repoName,
            private: true,
            description: `GitChat Group: ${groupName}`,
            auto_init: true
        })
    });

    if (!createRes.ok) {
        const err = await createRes.json();
        throw new Error(err.message || "Failed to create group");
    }

    return createRes.json();
};

export const findOrCreateChatRepo = async (
  currentUser: string,
  targetUser: string,
  token: string
): Promise<GitHubRepo> => {
  // 1. Determine Canonical Name (Alphabetical order ensures both users find the same repo)
  const users = [currentUser.toLowerCase(), targetUser.toLowerCase()].sort();
  const repoName = `gitchat-${users[0]}-${users[1]}`;

  // 2. Check if we already have access to this repo (owned by us or them)
  const accessibleRepos = await getChatRepos(token);
  const existing = accessibleRepos.find(r => r.name === repoName);
  if (existing) {
      return existing;
  }

  // 3. Create if not exists (Owned by currentUser)
  const createRes = await fetch(`${GITHUB_API_BASE}/user/repos`, {
    method: 'POST',
    headers: {
      Authorization: `token ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: repoName,
      private: true, // Default to private for privacy
      description: `GitChat conversation between ${users[0]} and ${users[1]}`,
      auto_init: true // Important: Creates the initial commit so we have a branch to work with
    })
  });

  if (!createRes.ok) {
    const err = await createRes.json();
    throw new Error(err.message || "Failed to create repository");
  }
  
  const newRepo: GitHubRepo = await createRes.json();

  // 4. Invite the partner
  await addCollaborator(currentUser, repoName, targetUser, token);

  return newRepo;
};

// --- Messaging & Content ---

export const fetchCommits = async (owner: string, repo: string, token: string): Promise<GitHubCommit[]> => {
  // Add timestamp to prevent caching
  const t = new Date().getTime();
  const response = await fetch(
    `${GITHUB_API_BASE}/repos/${owner}/${repo}/commits?per_page=100&t=${t}`,
    {
      cache: 'no-store',
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/vnd.github.v3+json',
      },
    }
  );

  if (!response.ok) {
    // Repo might be empty (just created), return empty
    return [];
  }

  return response.json();
};

export const sendCommitMessage = async (
  owner: string,
  repo: string,
  token: string,
  message: string,
  path: string = CHAT_LOCK_FILE
): Promise<void> => {
  
  // 1. Get the current file SHA (if it exists)
  let sha: string | undefined;
  try {
    const fileResponse = await fetch(
      `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${path}`,
      {
        headers: { Authorization: `token ${token}` },
        cache: 'no-store'
      }
    );
    if (fileResponse.ok) {
      const data = await fileResponse.json();
      sha = data.sha;
    }
  } catch (e) {
    // Ignore
  }

  // 2. Create/Update
  const content = btoa(Date.now().toString()); 

  const body = {
    message: message, 
    content: content,
    ...(sha ? { sha } : {}), 
  };

  const updateResponse = await fetch(
    `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${path}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `token ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  );

  if (!updateResponse.ok) {
    const err = await updateResponse.json();
    throw new Error(err.message || 'Failed to send message');
  }
};

export const sendReaction = async (owner: string, repo: string, token: string, targetSha: string, emoji: string, isAdding: boolean): Promise<void> => {
   const action = isAdding ? 'REACT' : 'UNREACT';
   await sendCommitMessage(owner, repo, token, `ACTION:${action}|${targetSha}|${emoji}`, CHAT_LOCK_FILE);
};

export const uploadFile = async (
  owner: string,
  repo: string,
  token: string,
  file: File
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
        try {
            const base64Content = (reader.result as string).split(',')[1];
            const timestamp = Date.now();
            const ext = file.name.split('.').pop() || '';
            const namePart = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
            const safeName = namePart.replace(/[^a-zA-Z0-9]/g, '_');
            const filename = `uploads/${timestamp}_${safeName}.${ext}`;

            const body = {
                message: `Uploaded ${file.name}`,
                content: base64Content,
            };

            const response = await fetch(
                `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${filename}`,
                {
                    method: 'PUT',
                    headers: {
                        Authorization: `token ${token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(body),
                }
            );

            if (!response.ok) {
                throw new Error("File upload failed");
            }
            resolve(filename);
        } catch (e) {
            reject(e);
        }
    };
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
};

// Helper to fetch file content (for displaying images in private repos)
export const getFileContent = async (owner: string, repo: string, path: string, token: string): Promise<string> => {
    // 1. Try fetching content directly (works for < 1MB)
    const response = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${path}`, {
        headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github.v3+json' }
    });

    let content = '';
    let sha = '';

    if (response.ok) {
        const data = await response.json();
        content = data.content;
        sha = data.sha;
    } else {
        // If failed (likely 403 too large), try to find SHA via parent directory listing
        const parentDir = path.includes('/') ? path.substring(0, path.lastIndexOf('/')) : '';
        const fileName = path.substring(path.lastIndexOf('/') + 1);
        
        // Fetch contents of parent dir (which lists files and their SHAs)
        const dirPath = parentDir || ''; // Empty string lists root
        const dirResponse = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${dirPath}`, {
            headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github.v3+json' }
        });
        
        if (dirResponse.ok) {
            const files = await dirResponse.json();
            if (Array.isArray(files)) {
                const fileObj = files.find((f: any) => f.name === fileName);
                if (fileObj) {
                    sha = fileObj.sha;
                }
            }
        }
    }

    // If we found SHA but no content (or content was empty/undefined due to API limit), fetch blob
    if (!content && sha) {
        const blobRes = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/git/blobs/${sha}`, {
             headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github.v3+json' }
        });
        if (blobRes.ok) {
            const blobData = await blobRes.json();
            content = blobData.content;
        }
    }

    if (!content) return '';

    // Determine mime type
    const extension = path.split('.').pop()?.toLowerCase();
    const mimeMap: Record<string, string> = {
        'png': 'image/png',
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'gif': 'image/gif',
        'webp': 'image/webp',
        'svg': 'image/svg+xml'
    };
    const mime = mimeMap[extension || ''] || 'image/jpeg';

    return `data:${mime};base64,${content.replace(/\n/g, '')}`;
}

// --- Typing & Editing ---

export const sendTypingStatus = async (
  owner: string,
  repo: string,
  user: string,
  token: string
): Promise<void> => {
  const path = `typing_status/${user}.json`;
  
  // Check if we updated recently to avoid spamming commits
  try {
     const checkRes = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/commits?path=${path}&per_page=1`, {
        headers: { Authorization: `token ${token}` }
     });
     if (checkRes.ok) {
        const commits = await checkRes.json();
        if (commits.length > 0) {
           const lastDate = new Date(commits[0].commit.author.date).getTime();
           if (Date.now() - lastDate < 10000) { // Throttle 10s
               return; 
           }
        }
     }
  } catch(e) {}

  // Update file
  let sha: string | undefined;
  try {
    const fileResponse = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${path}`, {
      headers: { Authorization: `token ${token}` }
    });
    if (fileResponse.ok) {
      const data = await fileResponse.json();
      sha = data.sha;
    }
  } catch(e) {}

  const content = btoa(JSON.stringify({ isTyping: true, timestamp: Date.now() }));
  
  await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${path}`, {
    method: 'PUT',
    headers: { Authorization: `token ${token}` },
    body: JSON.stringify({
      message: `Update typing status for ${user}`,
      content: content,
      ...(sha ? { sha } : {})
    })
  });
};

export const getPartnerTypingStatus = async (
  owner: string,
  repo: string,
  partner: string,
  token: string
): Promise<boolean> => {
   const path = `typing_status/${partner}.json`;
   try {
     const res = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${path}`, {
        headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github.v3+json' },
        cache: 'no-store'
     });
     if (!res.ok) return false;
     
     const data = await res.json();
     // Decode content
     const decoded = JSON.parse(atob(data.content.replace(/\n/g, '')));
     
     // Check if timestamp is recent (e.g. within 15 seconds)
     return (Date.now() - decoded.timestamp) < 15000;
   } catch (e) {
     return false;
   }
};

export const deleteMessage = async (owner: string, repo: string, token: string, targetSha: string): Promise<void> => {
   await sendCommitMessage(owner, repo, token, `ACTION:DELETE|${targetSha}`, CHAT_LOCK_FILE);
};

export const editMessage = async (owner: string, repo: string, token: string, targetSha: string, newText: string): Promise<void> => {
   // Use | as delimiter, so escape pipes in text? Simple replacement for now.
   const safeText = newText.replace(/\|/g, '│'); 
   await sendCommitMessage(owner, repo, token, `ACTION:EDIT|${targetSha}|${safeText}`, CHAT_LOCK_FILE);
};