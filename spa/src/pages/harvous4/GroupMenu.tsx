/** Behind the three dots of a notebook you share: its people and tools, finishing it, and leaving. */
import { useState } from 'react';
import Icon, { type IconName } from '@/components/react/Icon';
import { toast } from '@/utils/toast';
import { useLeaveSpace } from '../../hooks/mutations/useLeaveSpace';
import { toastError } from '../../lib/error-copy';
import Layer from './Layer';
import { useFinishing } from './finished';

function Row({ icon, title, line, onClick }: { icon: IconName; title: string; line: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick}>
        <span className="h4-rows__tile"><Icon name={icon} size={15} aria-hidden /></span>
        <span className="h4-rows__text"><strong>{title}</strong><span>{line}</span></span>
        <Icon name="caret-right" size={12} aria-hidden />
      </button>
    </li>
  );
}

export default function GroupMenu({ id, title, people, canLeave, onTools, onGone, onClose }: {
  id: string; title: string; people: string; canLeave: boolean; onTools: () => void; onGone: () => void; onClose: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const leave = useLeaveSpace();
  const { finish } = useFinishing();
  if (leaving) {
    const go = () =>
      leave.mutate({ spaceId: id }, {
        onSuccess: () => {
          toast.success(`You left ${title}`);
          onGone();
        },
        onError: (error) => toastError(error, 'Could not leave the group'),
      });
    return (
      <Layer label={`Leave ${title}?`} onClose={onClose} width={440} foot={
        <>
          <button type="button" className="h4-go" disabled={leave.isPending} onClick={go}>Leave group</button>
          <button type="button" className="h4-pill" onClick={() => setLeaving(false)}>Stay</button>
        </>
      }>
        <h2>Leave {title}?</h2>
        {people ? <p className="h4-none">{people}</p> : null}
        <ul className="h4-rows">
          <li className="h4-rows__still">
            <span className="h4-rows__tile"><Icon name="pen-to-square" size={15} aria-hidden /></span>
            <span className="h4-rows__text"><strong>Your pages come with you</strong><span>The group can no longer read them</span></span>
          </li>
          <li className="h4-rows__still">
            <span className="h4-rows__tile"><Icon name="user-group" size={15} aria-hidden /></span>
            <span className="h4-rows__text"><strong>Theirs stay there</strong><span>You need a new invite to come back</span></span>
          </li>
        </ul>
      </Layer>
    );
  }
  return (
    <Layer label="Notebook" onClose={onClose} width={440}>
      <h2>{title}</h2>
      <ul className="h4-rows">
        <Row icon="user-group" title="People and tools" line="Invite someone, plan and settings" onClick={onTools} />
        <Row icon="circle-check" title="Finish" line="Moves to Finished, on your shelf only" onClick={() => { void finish(id, title); onGone(); }} />
        {canLeave ? <Row icon="right-from-bracket" title="Leave group" line="Your pages stay yours" onClick={() => setLeaving(true)} /> : null}
      </ul>
    </Layer>
  );
}
