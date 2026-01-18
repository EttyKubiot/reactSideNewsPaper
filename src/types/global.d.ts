
export {}; // מונע התנגשות עם קבצי TypeScript אחרים

declare global {
  interface Window {
    electron: {
      loadUploads(): unknown;
      saveFile: (buffer: ArrayBuffer, fileName: string, fileType: string) => Promise<string>;
    };
  }
}