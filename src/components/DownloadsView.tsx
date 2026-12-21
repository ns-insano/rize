import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileArchive,
  FileAudio,
  FileCode2,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  HardDrive,
  Package,
  Usb,
  X,
} from 'lucide-react';
import type { DownloadItem, PcDriveInfo } from '../../shared/types';
import { downloadStatusText } from '../utils/downloadStatus';
import { formatBytes, formatEta, formatSpeed } from '../utils/format';

export type CategoryScope = 'all' | 'unfinished' | 'finished';
export type FileTypeFilter = 'any' | 'compressed' | 'documents' | 'music' | 'programs' | 'video';

export interface CategorySelection {
  scope: CategoryScope;
  fileType: FileTypeFilter;
}

interface DownloadsViewProps {
  downloads: DownloadItem[];
  drives: PcDriveInfo[];
  activeDownloadDir: string;
  onSelectDrive: (drive: PcDriveInfo) => Promise<void>;
  category: CategorySelection;
  showCategories: boolean;
  onHideCategories: () => void;
  onSelectCategory: (cat: CategorySelection) => void;
  selectedIds: string[];
  onChangeSelection: (ids: string[]) => void;
  onRowContextMenu: (e: React.MouseEvent, item: DownloadItem) => void;
  onShowProgress: (id: string) => void;
  onOpenFile: (id: string) => Promise<void>;
  onShowInFolder: (id: string) => Promise<void>;
}

const SUB_TYPES: { key: FileTypeFilter; label: string }[] = [
  { key: 'compressed', label: 'Compressed' },
  { key: 'documents', label: 'Documents' },
  { key: 'music', label: 'Music' },
  { key: 'programs', label: 'Programs' },
  { key: 'video', label: 'Video' },
];

function getFileCategory(fileName: string): FileTypeFilter | 'other' {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) return 'compressed';
  if (['pdf', 'doc', 'docx', 'txt', 'xls', 'xlsx', 'ppt', 'pptx', 'csv'].includes(ext)) return 'documents';
  if (['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a'].includes(ext)) return 'music';
  if (['exe', 'msi', 'apk', 'dmg', 'iso', 'appimage', 'bat'].includes(ext)) return 'programs';
  if (['mp4', 'mkv', 'avi', 'mov', 'webm', 'wmv', 'flv'].includes(ext)) return 'video';
  return 'other';
}

function SubTypeIcon({ type }: { type: FileTypeFilter | 'other' }) {
  if (type === 'compressed') return <FileArchive size={13} color="#D4A037" aria-hidden="true" />;
  if (type === 'documents') return <FileText size={13} color="#5B9BD5" aria-hidden="true" />;
  if (type === 'music') return <FileAudio size={13} color="#4EA88C" aria-hidden="true" />;
  if (type === 'programs') return <Package size={13} color="#5B9BD5" aria-hidden="true" />;
  if (type === 'video') return <FileVideo size={13} color="#D97B38" aria-hidden="true" />;
  return <FileCode2 size={13} color="#8E96A2" aria-hidden="true" />;
}

function formatDateShort(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  downloads,
  drives,
  activeDownloadDir,
  onSelectDrive,
  category,
  showCategories,
  onHideCategories,
  onSelectCategory,
  selectedIds,
  onChangeSelection,
  onRowContextMenu,
  onOpenFile,
  onShowProgress,
  onShowInFolder,
}) => {
  const [expanded, setExpanded] = useState({
    all: true,
    unfinished: false,
    finished: false,
    drives: true,
  });
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'status' | 'speed' | 'date'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleSort = (col: 'name' | 'size' | 'status' | 'speed' | 'date') => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir(col === 'name' ? 'asc' : 'desc');
    }
  };

  // Rubber-band marquee drag selection state (classic Windows ListView)
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const marqueeRef = useRef<SVGSVGElement | null>(null);
  const stopMarquee = useRef<(() => void) | null>(null);
  const skipClick = useRef(false);

  useEffect(() => () => stopMarquee.current?.(), []);

  const filtered = useMemo(() => {
    const list = downloads.filter((d) => {
      if (category.scope === 'unfinished' && d.status === 'completed') return false;
      if (category.scope === 'finished' && d.status !== 'completed') return false;
      if (category.fileType !== 'any' && getFileCategory(d.fileName) !== category.fileType) {
        return false;
      }
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.fileName.localeCompare(b.fileName) * mult;
      if (sortBy === 'size') return ((a.totalBytes || a.downloadedBytes) - (b.totalBytes || b.downloadedBytes)) * mult;
      if (sortBy === 'speed') return (a.speedBps - b.speedBps) * mult;
      if (sortBy === 'status') return a.status.localeCompare(b.status) * mult;
      return (a.createdAt - b.createdAt) * mult;
    });
  }, [downloads, category, sortBy, sortDir]);

  const primarySelectedId = selectedIds[selectedIds.length - 1] || null;
  const activeOrSelected = useMemo(
    () =>
      downloads.find((d) => d.id === primarySelectedId) ||
      downloads.find((d) => d.status === 'downloading') ||
      null,
    [downloads, primarySelectedId]
  );

  const activeDriveLetter = activeDownloadDir.slice(0, 2).toUpperCase();

  const handleRowClick = (e: React.MouseEvent, item: DownloadItem, index: number) => {
    if (e.ctrlKey || e.metaKey) {
      if (selectedIds.includes(item.id)) {
        onChangeSelection(selectedIds.filter((id) => id !== item.id));
      } else {
        onChangeSelection([...selectedIds, item.id]);
      }
    } else if (e.shiftKey && selectedIds.length > 0) {
      const lastId = selectedIds[selectedIds.length - 1];
      const lastIdx = filtered.findIndex((d) => d.id === lastId);
      if (lastIdx >= 0) {
        const [from, to] = lastIdx < index ? [lastIdx, index] : [index, lastIdx];
        onChangeSelection(filtered.slice(from, to + 1).map((d) => d.id));
        return;
      }
      onChangeSelection([item.id]);
    } else {
      onChangeSelection([item.id]);
    }
  };

  const handleTableMouseDown = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    skipClick.current = false;
    const container = tableWrapRef.current;
    const marquee = marqueeRef.current;
    const box = marquee?.querySelector('rect');
    if (!container || !marquee || !box || (event.target as HTMLElement).closest('thead, button')) return;

    stopMarquee.current?.();
    const bounds = container.getBoundingClientRect();
    const startX = event.clientX - bounds.left + container.scrollLeft;
    const startY = event.clientY - bounds.top + container.scrollTop;
    const rows = filtered.flatMap(({ id }) => {
      const row = rowRefs.current.get(id);
      if (!row) return [];
      const rect = row.getBoundingClientRect();
      return [{
        id,
        top: rect.top - bounds.top + container.scrollTop,
        bottom: rect.bottom - bounds.top + container.scrollTop,
      }];
    });
    let pointerX = event.clientX;
    let pointerY = event.clientY;
    let frame = 0;
    let lastIds = selectedIds;

    const paint = () => {
      frame = 0;
      const x = Math.max(0, Math.min(pointerX - bounds.left, bounds.width)) + container.scrollLeft;
      const y = Math.max(0, Math.min(pointerY - bounds.top, bounds.height)) + container.scrollTop;
      if (!skipClick.current && Math.hypot(x - startX, y - startY) < 6) return;
      skipClick.current = true;
      const left = Math.min(startX, x);
      const top = Math.min(startY, y);
      const bottom = Math.max(startY, y);
      marquee.style.visibility = 'visible';
      marquee.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      box.setAttribute('transform', `scale(${Math.max(1, Math.abs(x - startX))} ${Math.max(1, bottom - top)})`);

      const ids = rows.filter(row => row.bottom > top && row.top < bottom).map(row => row.id);
      if (ids.length !== lastIds.length || ids.some((id, index) => id !== lastIds[index])) {
        lastIds = ids;
        onChangeSelection(ids);
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onMove = (move: MouseEvent) => {
      pointerX = move.clientX;
      pointerY = move.clientY;
      schedule();
    };
    const finish = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      marquee.style.visibility = 'hidden';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', finish);
      container.removeEventListener('scroll', schedule);
      stopMarquee.current = null;
    };
    const onUp = (up: MouseEvent) => {
      if (up.button !== 0) return;
      if (frame) cancelAnimationFrame(frame);
      pointerX = up.clientX;
      pointerY = up.clientY;
      paint();
      finish();
    };

    stopMarquee.current = finish;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', finish);
    container.addEventListener('scroll', schedule, { passive: true });
  };

  const renderTreeBranch = (
    scope: CategoryScope,
    label: string,
    icon: React.ReactNode
  ) => {
    const isOpen = expanded[scope];
    const isRootSelected = category.scope === scope && category.fileType === 'any';
    return (
      <div key={scope}>
        <div className="win-tree-row-wrap">
          <button
            type="button"
            className="win-tree-chevron"
            aria-label={`Toggle ${label}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setExpanded((prev) => ({ ...prev, [scope]: !prev[scope] }))}
          >
            {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
          <button
            type="button"
            className={`win-tree-btn ${isRootSelected ? 'selected' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelectCategory({ scope, fileType: 'any' })}
          >
            {icon}
            <span>{label}</span>
          </button>
        </div>

        {isOpen && (
          <div className="win-tree-children">
            {SUB_TYPES.map((sub) => {
              const isSubSelected = category.scope === scope && category.fileType === sub.key;
              return (
                <button
                  key={sub.key}
                  type="button"
                  className={`win-tree-btn ${isSubSelected ? 'selected' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onSelectCategory({ scope, fileType: sub.key })}
                >
                  <SubTypeIcon type={sub.key} />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="win-split">
      {/* Left Sidebar: Expandable Categories Tree + Real PC Drives */}
      {showCategories && (
        <aside className="win-tree-box" aria-label="Categories and PC Drives">
          <div className="win-box-header">
            <span>Categories</span>
            <button
              type="button"
              className="win-box-close"
              aria-label="Hide categories"
              onClick={onHideCategories}
            >
              <X size={11} aria-hidden="true" />
            </button>
          </div>

          <div className="win-tree-list">
            {renderTreeBranch(
              'all',
              'All Downloads',
              <Folder size={13} color="#D4A037" fill="#D4A037" aria-hidden="true" />
            )}
            {renderTreeBranch(
              'unfinished',
              'Unfinished',
              <Download size={13} color="#4EA85B" aria-hidden="true" />
            )}
            {renderTreeBranch(
              'finished',
              'Finished',
              <CheckSquare size={13} color="#5B9BD5" aria-hidden="true" />
            )}

            {drives.length > 0 && (
              <>
                <div className="win-tree-divider" />
                <div className="win-tree-row-wrap">
                  <button
                    type="button"
                    className="win-tree-chevron"
                    aria-label="Toggle PC Drives"
                    onClick={() => setExpanded((prev) => ({ ...prev, drives: !prev.drives }))}
                  >
                    {expanded.drives ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  </button>
                  <span className="win-tree-section-label">Save to Drive</span>
                </div>

                {expanded.drives && (
                  <div className="win-tree-children">
                    {drives.map((d) => {
                      const isActive = d.letter.toUpperCase() === activeDriveLetter;
                      return (
                        <button
                          key={d.letter}
                          type="button"
                          className={`win-tree-btn ${isActive ? 'selected' : ''}`}
                          title={`${d.label} (${d.letter}) — ${d.freeGb} GB free`}
                          onClick={() => onSelectDrive(d)}
                        >
                          {d.driveType === 'removable' ? (
                            <Usb size={13} color="#D97B38" aria-hidden="true" />
                          ) : (
                            <HardDrive size={13} color="#6E9ECF" aria-hidden="true" />
                          )}
                          <span className="win-drive-name">
                            {d.letter} {d.label}
                          </span>
                          <span className="win-drive-free mono">{d.freeGb}G</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      )}

      {/* Right Win32 ListView Table with Blue Drag-Select Box */}
      <section className="win-list-box">
        <div
          ref={tableWrapRef}
          className="win-table-scroll"
          tabIndex={0}
          aria-label="Scrollable download list"
          style={{ position: 'relative' }}
          onMouseDown={handleTableMouseDown}
          onClickCapture={event => {
            if (!skipClick.current) return;
            skipClick.current = false;
            event.stopPropagation();
          }}
        >
          <table className="win-table" aria-label="Downloads">
            <thead>
              <tr>
                <th style={{ width: '27%' }} className="win-th-sort" onClick={() => toggleSort('name')}>
                  File Name {sortBy === 'name' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th style={{ width: '12%' }} className="win-th-sort" onClick={() => toggleSort('size')}>
                  Size {sortBy === 'size' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th style={{ width: '14%' }} className="win-th-sort" onClick={() => toggleSort('status')}>
                  Status {sortBy === 'status' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th style={{ width: '11%' }}>Time left</th>
                <th style={{ width: '13%' }} className="win-th-sort" onClick={() => toggleSort('speed')}>
                  Transfer rate {sortBy === 'speed' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th style={{ width: '10%' }} className="win-th-sort" onClick={() => toggleSort('date')}>
                  Added {sortBy === 'date' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                </th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item, idx) => {
                const isSelected = selectedIds.includes(item.id);
                const pct =
                  item.totalBytes > 0
                    ? Math.min(100, (item.downloadedBytes / item.totalBytes) * 100)
                    : item.status === 'completed'
                    ? 100
                    : 0;

                return (
                  <tr
                    key={item.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(item.id, el);
                      else rowRefs.current.delete(item.id);
                    }}
                    className={isSelected ? 'selected' : ''}
                    onClick={(e) => handleRowClick(e, item, idx)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!selectedIds.includes(item.id)) {
                        onChangeSelection([item.id]);
                      }
                      onRowContextMenu(e, item);
                    }}
                    onDoubleClick={() => {
                      if (item.status === 'completed') void onOpenFile(item.id);
                      else onShowProgress(item.id);
                    }}
                  >
                    <td>
                      <div className="win-file-cell">
                        <SubTypeIcon type={getFileCategory(item.fileName)} />
                        <span className="win-file-text" title={item.fileName}>
                          {item.fileName}
                        </span>
                      </div>
                    </td>
                    <td className="mono">
                      {item.totalBytes > 0
                        ? formatBytes(item.totalBytes)
                        : item.downloadedBytes > 0
                        ? formatBytes(item.downloadedBytes)
                        : '--'}
                    </td>
                    <td className="mono">
                      {item.status === 'completed' ? (
                        <span style={{ color: 'var(--signal-live)' }}>Complete</span>
                      ) : item.status === 'downloading' ? (
                        <div className="win-inline-prog">
                          <div
                            className="win-inline-prog-fill"
                            style={{ transform: `scaleX(${pct / 100})` }}
                          />
                          <span className="win-inline-prog-text" title={downloadStatusText(item)}>
                              {item.stage && item.stage !== 'transfer' ? downloadStatusText(item) : `${pct.toFixed(1)}%`}
                            </span>
                        </div>
                      ) : item.status === 'error' ? (
                        <span title={item.error} style={{ color: 'var(--signal-danger)' }}>Failed</span>
                      ) : (
                        downloadStatusText(item)
                      )}
                    </td>
                    <td className="mono">
                      {item.status === 'downloading' ? formatEta(item.etaSeconds) : ''}
                    </td>
                    <td className="mono">
                      {item.speedBps > 0 ? formatSpeed(item.speedBps) : ''}
                    </td>
                    <td className="mono">{formatDateShort(item.createdAt)}</td>
                    <td title={item.description}>{item.description}</td>
                  </tr>
                );
              })}

            </tbody>
          </table>

          {filtered.length === 0 && (
            <span className="win-empty-status" role="status">
              {downloads.length ? 'No downloads in this view' : 'No downloads'}
            </span>
          )}

          <svg ref={marqueeRef} className="win-marquee" aria-hidden="true" width="1" height="1" viewBox="0 0 1 1">
            <rect width="1" height="1" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>

        {/* Single-Line Bottom Stream Strip */}
        {activeOrSelected && (
          <div className="win-stream-strip">
            <div className="win-stream-meta">
              <span className="win-stream-name" title={activeOrSelected.fileName}>
                {activeOrSelected.fileName}
              </span>
              {activeOrSelected.error ? (
                <span className="win-stream-badge" style={{ color: 'var(--signal-danger)' }}>
                  {activeOrSelected.error}
                </span>
              ) : (
                <span className="win-stream-badge mono">
                  {activeOrSelected.connections} streams
                </span>
              )}
              {activeOrSelected.status === 'completed' && (
                <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                  <button type="button" className="btn btn-sm" onClick={() => onOpenFile(activeOrSelected.id)}>
                    <ExternalLink size={11} aria-hidden="true" /> Open
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => onShowInFolder(activeOrSelected.id)}>
                    <FolderOpen size={11} aria-hidden="true" /> Folder
                  </button>
                </div>
              )}
            </div>
            <div
              className="segment-strip"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, Math.min(32, activeOrSelected.segments.length))}, minmax(0, 1fr))`,
              }}
            >
              {(activeOrSelected.segments.length > 0
                ? activeOrSelected.segments.slice(0, 32)
                : [{ id: 0, start: 0, end: 1, downloaded: 0, status: 'pending' as const }]
              ).map((seg) => {
                const segLen = seg.end >= seg.start ? seg.end - seg.start + 1 : 0;
                const segPct =
                  seg.status === 'done'
                    ? 100
                    : segLen > 0
                    ? Math.min(100, (seg.downloaded / segLen) * 100)
                    : 0;
                return (
                  <div key={seg.id} className="segment-cell">
                    <div
                      className={`segment-fill ${
                        seg.status === 'done' ? 'done' : seg.status === 'error' ? 'error' : ''
                      }`}
                      style={{ transform: `scaleX(${segPct / 100})` }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
