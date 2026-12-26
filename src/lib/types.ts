export interface Photo {
  id: string;
  driveFileId: string;
  name: string;
  mimeType: string;
  folderId: string;
  folderPath: string;
  sizeBytes: number;
  width: number;
  height: number;
  takenAt: string; // ISO timestamp or YYYY-MM for month-only archive dates
  createdAt: string;
  cameraMake: string | null;
  cameraModel: string | null;
  lat: number | null;
  lng: number | null;
  isFavorite: boolean;
  tags: string[];
  aiCaption: string | null;
  aiObjects: string[];
  isDemo: boolean;
  liveVideoId?: string | null;
}

export interface FolderSummary {
  id: string;
  name: string;
  path: string;
  photoCount: number;
  coverPhotoId: string;
  latestTakenAt: string;
}

export interface Album {
  id: string;
  name: string;
  description: string;
  coverPhotoId: string | null;
  photoCount: number;
  createdAt: string;
}

export interface ShareLink {
  token: string;
  albumId: string;
  albumName?: string;
  title: string;
  hasPin: boolean;
  allowOriginals: boolean;
  expiresAt: string | null;
  createdAt: string;
  views: number;
}

export interface PhotoComment {
  id: string;
  photoId: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface GalleryStats {
  totalPhotos: number;
  totalVideos: number;
  totalFavorites: number;
  totalFolders: number;
  totalAlbums: number;
  totalWithGps: number;
  totalSizeBytes: number;
  driveConfigured: boolean;
  rootFolderId: string;
  lastSyncAt: string | null;
  demoMode: boolean;
}
