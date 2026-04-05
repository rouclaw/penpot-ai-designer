import styles from './status-bar.module.css';

export type ProgressMessage =
  | { type: 'progress'; payload: string }
  | { type: 'progress-done' }
  | { type: 'progress-error'; payload: string };

export type StatusBarController = {
  handle: (msg: ProgressMessage) => void;
  destroy: () => void;
  getText: () => string;
  getProgressWidth: () => string;
  isVisible: () => boolean;
  isError: () => boolean;
};

export function mountStatusBar(root: HTMLElement): StatusBarController {
  const el = document.createElement('div');
  el.className = styles.root;

  const text = document.createElement('div');
  text.className = styles.text;

  const right = document.createElement('div');
  right.className = styles.right;

  const track = document.createElement('div');
  track.className = styles.track;

  const fill = document.createElement('div');
  fill.className = styles.fill;

  track.appendChild(fill);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = styles.close;
  close.setAttribute('aria-label', '关闭状态条');
  close.textContent = '×';

  right.appendChild(track);
  right.appendChild(close);
  el.appendChild(text);
  el.appendChild(right);

  root.prepend(el);

  let hideTimer: number | null = null;
  let visible = false;
  let error = false;

  const clearHide = () => {
    if (hideTimer != null) window.clearTimeout(hideTimer);
    hideTimer = null;
  };

  const show = () => {
    clearHide();
    el.classList.add(styles.visible);
    el.classList.remove(styles.fadeOut);
    visible = true;
  };

  const hide = () => {
    clearHide();
    el.classList.remove(styles.visible);
    el.classList.remove(styles.fadeOut);
    fill.style.width = '0%';
    visible = false;
  };

  const setError = (on: boolean) => {
    error = on;
    if (on) {
      el.classList.add(styles.error);
      fill.classList.add(styles.errorFill);
      return;
    }
    el.classList.remove(styles.error);
    fill.classList.remove(styles.errorFill);
  };

  const animateProgress = () => {
    fill.style.width = '0%';
    requestAnimationFrame(() => {
      fill.style.width = '100%';
    });
  };

  close.addEventListener('click', () => {
    hide();
  });

  const handle = (msg: ProgressMessage) => {
    if (msg.type === 'progress') {
      setError(false);
      show();
      text.textContent = msg.payload;
      animateProgress();
      return;
    }

    if (msg.type === 'progress-done') {
      setError(false);
      show();
      text.textContent = '生成完成';
      fill.style.width = '100%';
      clearHide();
      hideTimer = window.setTimeout(() => {
        el.classList.add(styles.fadeOut);
        hideTimer = window.setTimeout(() => hide(), 220);
      }, 1500);
      return;
    }

    if (msg.type === 'progress-error') {
      setError(true);
      show();
      text.textContent = msg.payload;
      fill.style.width = '100%';
      clearHide();
      return;
    }
  };

  const destroy = () => {
    clearHide();
    el.remove();
  };

  return {
    handle,
    destroy,
    getText: () => text.textContent ?? '',
    getProgressWidth: () => fill.style.width,
    isVisible: () => visible,
    isError: () => error,
  };
}

export function isProgressMessage(data: unknown): data is ProgressMessage {
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  const type = d.type;
  if (type === 'progress') return typeof d.payload === 'string';
  if (type === 'progress-error') return typeof d.payload === 'string';
  if (type === 'progress-done') return true;
  return false;
}
