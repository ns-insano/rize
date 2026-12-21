import type { DownloadItem } from '../../shared/types';

export function downloadStatusText(item: DownloadItem): string {
  if (item.status === 'queued') return 'Waiting in queue';
  if (item.status === 'paused') return 'Paused';
  if (item.status === 'cancelled') return 'Cancelled';
  if (item.status === 'completed') return 'Complete';
  if (item.status === 'error') return 'Failed';
  switch (item.stage) {
    case 'formats': return 'Checking formats';
    case 'video': return 'Downloading video';
    case 'audio': return 'Downloading audio';
    case 'merging': return 'Merging video and audio';
    case 'converting': return 'Converting to MP3';
    case 'connecting': return 'Connecting';
    default: return item.status === 'probing' ? 'Connecting' : 'Downloading';
  }
}
