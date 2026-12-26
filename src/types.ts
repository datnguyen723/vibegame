export type GameCategory =
  | 'Hành động'
  | 'Giải đố'
  | 'Arcade'
  | 'Chiến thuật'
  | 'Thư giãn'
  | 'Khác';

export interface GameComment {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

export interface GameFileMeta {
  fileName: string;
  originalName: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface GameRecord {
  id: string;
  slug: string;
  title: string;
  version: string;
  summary: string;
  category: GameCategory;
  controls: string;
  coverUrl: string | null;
  coverTheme: string;
  htmlFile: GameFileMeta | null;
  exeFile: GameFileMeta | null;
  externalDownloadUrl: string | null;
  plays: number;
  downloads: number;
  likes: number;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
  comments: GameComment[];
  htmlChunkCount?: number;
  inCloud?: boolean;
}

export interface AuthStatusResponse {
  configured: boolean;
  hasUsername: boolean;
  usesEnvPasscode: boolean;
  authenticated: boolean;
  username?: string;
}

export interface GameBackupPayload {
  version: number;
  exportedAt: string;
  games: GameRecord[];
  htmlFiles: Record<string, string>;
}
