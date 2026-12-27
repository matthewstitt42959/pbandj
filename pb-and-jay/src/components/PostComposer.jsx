import React, { useState, useEffect } from 'react';

const PostComposer = ({
  authorName,
  onSubmit,
  disabled,
  error,
  appendText,
  draftKey,
  submitLabel = 'Post',
  placeholder = 'Describe your action... (tip: type /roll 1d20+3 for dice rolls)',
}) => {
  // What you are typing survives a refresh, until it is posted.
  const [content, setContent] = useState(() => (draftKey && localStorage.getItem(draftKey)) || '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (!draftKey) return;
    if (content) localStorage.setItem(draftKey, content);
    else localStorage.removeItem(draftKey);
  }, [draftKey, content]);

  useEffect(() => {
    if (!appendText) return;
    setContent(prev => prev ? `${prev}\n${appendText.text}` : appendText.text);
  }, [appendText]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || disabled || saving) return;
    setSaving(true);
    setFailed('');
    try {
      await onSubmit(trimmed);
      setContent('');
    } catch (err) {
      setFailed(err.message);
      if (err.text) setContent(err.text);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="post-composer" onSubmit={handleSubmit}>
      <label className="post-composer__label">
        Post as <strong>{authorName}</strong>
      </label>
      <textarea
        className="post-composer__input"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder={placeholder}
        rows={4}
        disabled={disabled || saving}
      />
      {(failed || error) && <p className="post-composer__error" role="alert">{failed || error}</p>}
      <div className="post-composer__actions">
        <button type="submit" className="btn btn--primary" disabled={disabled || saving || !content.trim()}>
          {saving ? 'Saving…' : disabled ? 'Waiting for DM...' : submitLabel}
        </button>
      </div>
    </form>
  );
};

export default PostComposer;
