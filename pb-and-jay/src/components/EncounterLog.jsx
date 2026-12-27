import React, { useEffect, useRef, useState } from 'react';

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function AiActionsAccordion({ aiActions }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ai-actions">
      <button className="ai-actions__toggle" onClick={() => setOpen(o => !o)}>
        {open ? '▲' : '▼'} Party actions ({aiActions.length} characters)
      </button>
      {open && (
        <div className="ai-actions__list">
          {aiActions.map((a, i) => (
            <div key={i} className="ai-action">
              <span className="ai-action__name">{a.character}</span>
              <p className="ai-action__text">{a.action}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PostText({ content }) {
  return content.split('\n').map((line, i) => (
    <p key={i} className={/^(🎲|✨|💰|📜) /u.test(line) ? 'log-roll' : undefined}>{line}</p>
  ));
}

/** One post in a window of its own, in large text. Esc, the button or a tap outside closes it. */
function PostReader({ post, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden'; // the page behind stays put
    return () => { document.body.style.overflow = overflow; };
  }, []);
  return (
    <dialog ref={ref} className="post-reader" aria-label={`Post by ${post.author}`} onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current.close(); }}>
      <div className="post-reader__page">
        <header className="post-reader__head">
          <strong>{post.author}</strong>
          <time>{formatTime(post.timestamp)}</time>
        </header>
        <div className="post-reader__text" tabIndex={0}><PostText content={post.content} /></div>
        <button type="button" className="btn btn--primary post-reader__close" onClick={() => ref.current.close()}>Close</button>
      </div>
    </dialog>
  );
}

function PostEntry({ post, canEdit, onEdit, onDelete }) {
  const isDM = post.type === 'dm';
  const [expanded, setExpanded] = useState(false);
  const [reading, setReading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState(post.content);
  const [saving, setSaving] = useState(false);
  const isLong = post.content.length > 280 && !post.content.includes('🎲'); // never fold a fight away

  const handleSave = async () => {
    if (!editContent.trim() || editContent.trim() === post.content) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onEdit(post.id, editContent.trim());
    } finally {
      setSaving(false);
      setEditing(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete this post by ${post.author}?`)) return;
    await onDelete(post.id);
  };

  return (
    <article className={`log-entry ${isDM ? 'log-entry--dm' : 'log-entry--player'}`}>
      <header className="log-entry__header">
        <span className="log-entry__author">{post.author}</span>
        {isDM && !editing && <button type="button" className="log-entry__open" onClick={() => setReading(true)}>⤢ Open</button>}
        <div className="log-entry__meta">
          <time className="log-entry__time">{formatTime(post.timestamp)}</time>
          {canEdit && (
            <div className="log-entry__actions">
              <button className="log-entry__action-btn" title="Edit post" onClick={() => { setEditContent(post.content); setEditing(true); }}>✏</button>
              <button className="log-entry__action-btn log-entry__action-btn--del" title="Delete post" onClick={handleDelete}>✕</button>
            </div>
          )}
        </div>
      </header>

      {editing ? (
        <div className="log-entry__edit">
          <textarea
            className="log-entry__edit-input"
            value={editContent}
            onChange={e => setEditContent(e.target.value)}
            rows={Math.max(3, editContent.split('\n').length + 1)}
            autoFocus
          />
          <div className="log-entry__edit-actions">
            <button className="btn btn--primary btn--xs" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button className="btn btn--ghost btn--xs" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          {/* Tapping a DM post opens it too, unless the tap was selecting text */}
          <div
            className={`log-entry__body${isLong && !expanded ? ' log-entry__body--clamped' : ''}${isDM ? ' log-entry__body--opens' : ''}`}
            onClick={isDM ? () => { if (!window.getSelection()?.toString()) setReading(true); } : undefined}
          >
            <PostText content={post.content} />
          </div>
          {isLong && isDM && <button className="read-more-btn" onClick={() => setReading(true)}>Read it all</button>}
          {isLong && !isDM && (
            <button className="read-more-btn" onClick={() => setExpanded(e => !e)}>
              {expanded ? 'Show less' : 'Read more'}
            </button>
          )}
        </>
      )}

      {reading && <PostReader post={post} onClose={() => setReading(false)} />}

      {isDM && post.aiActions?.length > 0 && (
        <AiActionsAccordion aiActions={post.aiActions} />
      )}
    </article>
  );
}

const EncounterLog = ({ posts, isLoading, postsReady, postsFetchError, isDm, onEdit, onDelete, follow = false }) => {
  const bottomRef = useRef(null);
  const logRef = useRef(null);
  const userScrolledUp = useRef(false);
  const lastTop = useRef(0);

  const handleScroll = () => {
    const el = logRef.current;
    if (!el) return;
    // A small nudge to reread a line or two shouldn't count as "still at the bottom" — an AI
    // round can add several posts in quick succession (party actions, then DM narration), each
    // re-triggering the scrollToBottom effect below. An 80px allowance let those re-triggers
    // yank the view back down out from under a manual scroll that hadn't gone far enough yet.
    // Only a move upwards counts: our own smooth scroll passes through "not at the bottom" too.
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= 24) userScrolledUp.current = false;
    else if (el.scrollTop < lastTop.current) userScrolledUp.current = true;
    lastTop.current = el.scrollTop;
  };

  const scrollToBottom = (smooth = true) => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
  };

  const shown = useRef({ first: undefined, count: 0 });
  const startOfNews = useRef(null); // the post to keep at the top; null keeps the end in view
  const settle = (smooth) => {
    const el = logRef.current;
    const post = el && startOfNews.current !== null && el.querySelectorAll(':scope > .log-entry')[startOfNews.current];
    if (!post) return scrollToBottom(smooth);
    const top = el.scrollTop + post.getBoundingClientRect().top - el.getBoundingClientRect().top - 4;
    return el.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' });
  };

  // Opens at the newest post. Later arrivals scroll to where the new part STARTS, so a whole
  // round of a fight reads from the top down. A manual scroll-up is respected, except in a
  // fight (`follow`), where the reader has just taken a turn and wants its result. Nothing else should force
  // a scroll reset: the log stays mounted across mobile tab switches (mobile-hidden is
  // CSS-only), so a reading position set before switching away is preserved automatically.
  useEffect(() => {
    const { first, count } = shown.current;
    const same = count > 0 && posts[0]?.id === first;
    shown.current = { first: posts[0]?.id, count: posts.length };
    if (same && posts.length === count && !isLoading) return;
    if (userScrolledUp.current && !(follow && same)) return;
    userScrolledUp.current = false;
    startOfNews.current = same && posts.length > count ? count : null;
    settle(true);
  }, [posts, isLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  // The log changes size when a fight opens or its controls do; keep the same place in view.
  useEffect(() => {
    if (!window.ResizeObserver || !logRef.current) return undefined;
    const watch = new ResizeObserver(() => { if (!userScrolledUp.current) settle(false); });
    watch.observe(logRef.current);
    return () => watch.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="log-window" ref={logRef} onScroll={handleScroll}>
      {!postsReady && posts.length === 0 && (
        <div className="log-empty">
          <span className="log-empty__text">Loading posts…</span>
        </div>
      )}
      {postsReady && postsFetchError && (
        <div className="log-empty">
          <span className="log-empty__text" style={{ color: '#ff8a80' }}>
            Could not load posts: {postsFetchError}
          </span>
        </div>
      )}
      {postsReady && !postsFetchError && posts.length === 0 && !isLoading && (
        <div className="log-empty">
          <span className="log-empty__text">No posts yet. Be the first to write something!</span>
        </div>
      )}
      {posts.map((post) => (
        <PostEntry
          key={post.id}
          post={post}
          canEdit={isDm && !!onEdit}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
      {isLoading && (
        <div className="log-entry log-entry--dm log-entry--loading">
          <span className="dm-typing">The DM is weaving the tale...</span>
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
};

export default EncounterLog;
