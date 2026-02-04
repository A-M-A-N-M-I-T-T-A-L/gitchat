export interface ChatMessage {
  sha: string;
  originalSha?: string; // Track original commit SHA for edits
  message: string;
  author: {
    name: string;
    email: string;
    date: string;
    avatarUrl?: string;
  };
  isGemini?: boolean;
  isEdited?: boolean;
  isDeleted?: boolean;
  reactions?: { [emoji: string]: string[] }; // emoji -> array of usernames
}

export interface UserProfile {
  login: string;
  avatar_url: string;
  name: string;
  email?: string;
}

export interface ChatSession {
  repoName: string;
  repoOwner: string; // Added to support shared repos
  partnerName: string;
  repoUrl: string;
}

export enum AppStatus {
  LOGIN = 'LOGIN',
  DASHBOARD = 'DASHBOARD',
  CHAT = 'CHAT',
  ERROR = 'ERROR'
}

// GitHub API Response Types (Partial)
export interface GitHubCommit {
  sha: string;
  commit: {
    message: string;
    author: {
      name: string;
      email: string;
      date: string;
    };
  };
  author: {
    login: string;
    avatar_url: string;
  } | null;
}

export interface GitHubRepo {
  name: string;
  full_name: string;
  html_url: string;
  private: boolean;
  owner: {
    login: string;
    avatar_url: string;
  };
}