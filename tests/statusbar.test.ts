import { isProgressMessage, mountStatusBar } from '../src/ui/StatusBar';

describe('StatusBar progress', () => {
  test('progress -> 文案更新 + 进度条从 0 到 100', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);

    const raf = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    const bar = mountStatusBar(root);
    expect(bar.isVisible()).toBe(false);

    bar.handle({ type: 'progress', payload: '正在创建：按钮' });
    expect(bar.isVisible()).toBe(true);
    expect(bar.getText()).toBe('正在创建：按钮');
    expect(bar.getProgressWidth()).toBe('100%');

    raf.mockRestore();
    bar.destroy();
    root.remove();
  });

  test('连续 progress 序列 -> 文案实时切换', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);

    const raf = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    const bar = mountStatusBar(root);

    bar.handle({ type: 'progress', payload: '正在创建：A' });
    expect(bar.getText()).toBe('正在创建：A');
    expect(bar.getProgressWidth()).toBe('100%');

    bar.handle({ type: 'progress', payload: '正在创建：B' });
    expect(bar.getText()).toBe('正在创建：B');
    expect(bar.getProgressWidth()).toBe('100%');

    raf.mockRestore();
    bar.destroy();
    root.remove();
  });

  test('progress-done -> 生成完成并 1.5s 后淡出隐藏', () => {
    jest.useFakeTimers();
    const root = document.createElement('div');
    document.body.appendChild(root);
    const bar = mountStatusBar(root);

    bar.handle({ type: 'progress-done' });
    expect(bar.isVisible()).toBe(true);
    expect(bar.getText()).toBe('生成完成');

    jest.advanceTimersByTime(1500 + 230);
    expect(bar.isVisible()).toBe(false);
    jest.useRealTimers();
    bar.destroy();
    root.remove();
  });

  test('progress-error -> 错误样式常驻直到关闭', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const bar = mountStatusBar(root);

    bar.handle({ type: 'progress-error', payload: '失败：网络超时' });
    expect(bar.isVisible()).toBe(true);
    expect(bar.isError()).toBe(true);
    expect(bar.getText()).toBe('失败：网络超时');

    const btn = root.querySelector('button[aria-label="关闭状态条"]') as HTMLButtonElement | null;
    expect(btn).not.toBeNull();
    btn?.click();
    expect(bar.isVisible()).toBe(false);

    bar.destroy();
    root.remove();
  });

  test('isProgressMessage 识别', () => {
    expect(isProgressMessage({ type: 'progress', payload: 'x' })).toBe(true);
    expect(isProgressMessage({ type: 'progress-done' })).toBe(true);
    expect(isProgressMessage({ type: 'progress-error', payload: 'x' })).toBe(true);
    expect(isProgressMessage({ type: 'progress', payload: 1 })).toBe(false);
    expect(isProgressMessage({})).toBe(false);
  });
});
