/** 浏览器不能使用 WebGL 2 时，代替整个界面 */
export function Unsupported({ onRetry }: { onRetry(): void }) {
  return (
    <main className="unsupported">
      <h1>无法绘制星空</h1>
      <p>
        这里需要 WebGL
        2，而当前浏览器没有提供。请更新浏览器，或在浏览器设置中打开「硬件加速」后重试。
      </p>
      <button type="button" className="button" onClick={onRetry}>
        重试
      </button>
    </main>
  );
}
