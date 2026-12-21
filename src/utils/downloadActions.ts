export function canPlayFile(fileName: string): boolean {
  return /\.(mp3|m4a|aac|wav|flac|ogg|opus|mp4|m4v|mov|webm|mkv|avi|wmv)$/i.test(fileName);
}
