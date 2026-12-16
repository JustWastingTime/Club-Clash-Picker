import { useState } from 'react';
import { copyTeamImage } from '../lib/teamImage';

interface CopyTeamImageButtonProps {
  /** The team's section of the board. */
  getTarget: () => HTMLElement | null;
  teamName: string;
}

type Status = 'idle' | 'working' | 'copied' | 'downloaded' | 'failed';

const LABELS: Record<Status, string> = {
  idle: 'Copy image',
  working: 'Copying…',
  copied: 'Copied!',
  downloaded: 'Saved as PNG',
  failed: 'Copy failed',
};

/** Screenshots one team (header and board) and puts it on the clipboard. */
export function CopyTeamImageButton({ getTarget, teamName }: CopyTeamImageButtonProps) {
  const [status, setStatus] = useState<Status>('idle');

  const onClick = () => {
    const element = getTarget();
    if (!element || status === 'working') return;
    setStatus('working');
    copyTeamImage(element, teamName)
      .then((result) => setStatus(result))
      .catch((error) => {
        console.error('Copying team image failed', error);
        setStatus('failed');
      })
      .finally(() => setTimeout(() => setStatus('idle'), 2000));
  };

  return (
    <button
      className="btn btn-sm btn-ghost"
      data-capture-hide
      onClick={onClick}
      disabled={status === 'working'}
      title="Copy a screenshot of this team to the clipboard"
    >
      {LABELS[status]}
    </button>
  );
}
