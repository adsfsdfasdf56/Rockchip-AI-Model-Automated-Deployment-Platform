import crypto from 'node:crypto';
import { Errors } from './errors.js';

export type TaskType = 'download' | 'freq-apply' | 'precheck' | 'deploy';
/** waiting = 需要用户在终端手动执行命令后继续；canceled = 用户主动取消 */
export type TaskStatus = 'pending' | 'running' | 'waiting' | 'completed' | 'failed' | 'canceled';
export type TaskStepStatus = 'pending' | 'running' | 'waiting' | 'success' | 'failed' | 'skipped' | 'not_implemented';

export interface TaskLog {
  time: string;
  level: 'info' | 'success' | 'warn' | 'error';
  text: string;
}

export interface TaskStep {
  key: string;
  label: string;
  status: TaskStepStatus;
  detail?: string;
}

/** 需要用户手动介入的操作（root 权限命令只在终端执行，网页不收集密码） */
export interface TaskActionRequired {
  kind: 'swap';
  commands: string[];
  note: string;
  /** 是否允许跳过检查继续（由后端按内存估算判定） */
  canSkip: boolean;
}

export interface TaskInfo {
  id: string;
  type: TaskType;
  deviceId?: string;
  status: TaskStatus;
  progress: number;
  message: string;
  logs: TaskLog[];
  result?: unknown;
  error?: { code: number; message: string };
  steps?: TaskStep[];
  progressDetail?: string;
  actionRequired?: TaskActionRequired;
  cancelable?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ContinueChoice = 'recheck' | 'skip';

/** 任务被用户取消时在流水线内部抛出的哨兵错误 */
export class TaskCancelled extends Error {
  code = 49900;
  constructor(message = '任务已取消') {
    super(message);
    this.name = 'TaskCancelled';
  }
}

type Listener = (task: TaskInfo) => void;
const MAX_TASKS = 50;

class TaskManager {
  private tasks = new Map<string, TaskInfo>();
  private order: string[] = [];
  private listeners = new Set<Listener>();
  private locks = new Set<string>();
  private waiters = new Map<string, { resolve: (choice: ContinueChoice) => void; reject: (err: Error) => void }>();
  private cancelHooks = new Map<string, Set<() => void>>();

  onUpdate(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  snapshot(task: TaskInfo): TaskInfo {
    return {
      ...task,
      logs: [...task.logs],
      ...(task.steps ? { steps: task.steps.map((s) => ({ ...s })) } : {}),
    };
  }

  private emit(task: TaskInfo) {
    const snap = this.snapshot(task);
    for (const fn of this.listeners) {
      try { fn(snap); } catch {}
    }
  }

  get(id: string): TaskInfo | undefined {
    return this.tasks.get(id);
  }

  list(): TaskInfo[] {
    return [...this.order].reverse().map((id) => this.tasks.get(id)!).filter(Boolean);
  }

  private touch(task: TaskInfo) {
    task.updatedAt = new Date().toISOString();
    this.emit(task);
  }

  private clearPending(task: TaskInfo) {
    task.actionRequired = undefined;
    task.cancelable = false;
    task.progressDetail = undefined;
    this.waiters.delete(task.id);
    this.cancelHooks.delete(task.id);
  }

  log(id: string, text: string, level: TaskLog['level'] = 'info') {
    const t = this.tasks.get(id);
    if (!t) return;
    t.logs.push({ time: new Date().toISOString(), level, text });
    this.touch(t);
  }

  progress(id: string, progress: number, message?: string) {
    const t = this.tasks.get(id);
    if (!t) return;
    t.progress = Math.max(0, Math.min(100, Math.round(progress)));
    if (message) t.message = message;
    if (t.status === 'pending') t.status = 'running';
    this.touch(t);
  }

  create(type: TaskType, opts: { deviceId?: string; message?: string } = {}): TaskInfo {
    const now = new Date().toISOString();
    const task: TaskInfo = {
      id: `task_${crypto.randomBytes(6).toString('hex')}`,
      type,
      deviceId: opts.deviceId,
      status: 'pending',
      progress: 0,
      message: opts.message || '任务已创建',
      logs: [],
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.id, task);
    this.order.push(task.id);
    while (this.order.length > MAX_TASKS) {
      const old = this.order.shift();
      if (old) this.tasks.delete(old);
    }
    this.touch(task);
    return task;
  }

  /** 设置任务的步骤列表（用于 WebUI 纵向过程线） */
  setSteps(id: string, steps: TaskStep[]) {
    const t = this.tasks.get(id);
    if (!t) return;
    t.steps = steps.map((s) => ({ ...s }));
    this.touch(t);
  }

  updateStep(id: string, key: string, patch: Partial<Omit<TaskStep, 'key' | 'label'>>) {
    const t = this.tasks.get(id);
    if (!t || !t.steps) return;
    const step = t.steps.find((s) => s.key === key);
    if (!step) return;
    Object.assign(step, patch);
    if (patch.detail === undefined) delete step.detail;
    this.touch(t);
  }

  /** 进入等待态：挂起流水线，直到用户选择「重新检测」或「跳过」；取消时抛出 TaskCancelled */
  wait(id: string, action: TaskActionRequired, message = '需要手动操作后继续'): Promise<ContinueChoice> {
    const t = this.tasks.get(id);
    if (!t) return Promise.reject(new TaskCancelled('任务不存在或已过期'));
    const prev = this.waiters.get(id);
    if (prev) {
      this.waiters.delete(id);
      prev.reject(new TaskCancelled('等待状态已被新的操作请求替换'));
    }
    t.status = 'waiting';
    t.actionRequired = action;
    t.cancelable = true;
    t.message = message;
    this.touch(t);
    return new Promise<ContinueChoice>((resolve, reject) => {
      this.waiters.set(id, { resolve, reject });
    });
  }

  /** 用户完成手动操作后继续（recheck=重新检测 / skip=跳过检查） */
  continue(id: string, choice: ContinueChoice): TaskInfo {
    const t = this.tasks.get(id);
    if (!t) throw Errors.notFound('任务不存在或已过期');
    const waiter = this.waiters.get(id);
    if (t.status !== 'waiting' || !waiter) throw Errors.conflict('任务当前不处于等待手动操作的状态');
    this.waiters.delete(id);
    t.status = 'running';
    t.actionRequired = undefined;
    t.cancelable = (this.cancelHooks.get(id)?.size ?? 0) > 0;
    t.message = choice === 'skip' ? '已跳过检查，继续执行' : '正在重新检测…';
    this.touch(t);
    waiter.resolve(choice);
    return this.snapshot(t);
  }

  /** 注册取消钩子（用于终止子进程 / 清理临时文件）；注册后任务对前端标记为可取消 */
  onCancel(id: string, fn: () => void): () => void {
    let set = this.cancelHooks.get(id);
    if (!set) {
      set = new Set();
      this.cancelHooks.set(id, set);
    }
    set.add(fn);
    const t = this.tasks.get(id);
    if (t && !t.cancelable) {
      t.cancelable = true;
      this.touch(t);
    }
    return () => {
      set!.delete(fn);
      const cur = this.tasks.get(id);
      if (cur && cur.status !== 'waiting') {
        cur.cancelable = (this.cancelHooks.get(id)?.size ?? 0) > 0;
        this.touch(cur);
      }
    };
  }

  /** 用户取消：等待态直接结束流水线；运行态触发已注册的取消钩子，由流水线自身收尾 */
  cancel(id: string): TaskInfo {
    const t = this.tasks.get(id);
    if (!t) throw Errors.notFound('任务不存在或已过期');
    if (t.status === 'completed' || t.status === 'failed' || t.status === 'canceled') {
      throw Errors.conflict('任务已结束，无法取消');
    }
    const waiter = this.waiters.get(id);
    if (t.status === 'waiting' && waiter) {
      this.waiters.delete(id);
      t.message = '正在取消…';
      this.touch(t);
      waiter.reject(new TaskCancelled('用户已取消任务'));
      return this.snapshot(t);
    }
    const hooks = this.cancelHooks.get(id);
    if (!hooks || hooks.size === 0) throw Errors.conflict('当前任务执行中暂不支持取消');
    t.message = '正在取消…';
    this.touch(t);
    for (const fn of hooks) {
      try { fn(); } catch {}
    }
    return this.snapshot(t);
  }

  private finishSteps(task: TaskInfo, status: 'failed' | 'skipped', detail: string) {
    if (!task.steps) return;
    for (const s of task.steps) {
      if (s.status === 'running' || s.status === 'waiting') {
        s.status = status;
        s.detail = detail;
      }
    }
  }

  complete(id: string, result: unknown, message = '任务完成') {
    const t = this.tasks.get(id);
    if (!t) return;
    this.clearPending(t);
    t.status = 'completed';
    t.progress = 100;
    t.message = message;
    t.result = result;
    this.touch(t);
  }

  fail(id: string, code: number, message: string, result?: unknown) {
    const t = this.tasks.get(id);
    if (!t) return;
    this.clearPending(t);
    t.status = 'failed';
    t.message = message;
    t.error = { code, message };
    if (result !== undefined) t.result = result;
    t.logs.push({ time: new Date().toISOString(), level: 'error', text: message });
    this.finishSteps(t, 'failed', message);
    this.touch(t);
  }

  canceled(id: string, message = '任务已取消') {
    const t = this.tasks.get(id);
    if (!t) return;
    this.clearPending(t);
    t.status = 'canceled';
    t.message = message;
    t.logs.push({ time: new Date().toISOString(), level: 'warn', text: message });
    this.finishSteps(t, 'skipped', '任务已取消');
    this.touch(t);
  }

  /** 同一对象（设备 / 主机）单锁互斥 */
  acquireLock(key: string, actionLabel: string, subject = '设备') {
    if (this.locks.has(key)) {
      throw Errors.conflict(`${subject}正在执行其他操作，暂不能${actionLabel}，请稍后再试`);
    }
    this.locks.add(key);
    return () => this.locks.delete(key);
  }

  isLocked(key: string) {
    return this.locks.has(key);
  }

  run(id: string, fn: (task: TaskInfo) => Promise<void>) {
    const t = this.tasks.get(id);
    if (!t) return;
    t.status = 'running';
    this.touch(t);
    Promise.resolve()
      .then(() => fn(t))
      .catch((err: unknown) => {
        const e = err as { code?: number; message?: string };
        if (e?.code === 49900) {
          this.canceled(id, e.message || '任务已取消');
          return;
        }
        const code = typeof e?.code === 'number' ? e.code : 50000;
        const msg = e?.message && /[\u4e00-\u9fa5]/.test(e.message) ? e.message : `任务执行失败：${e?.message || '未知错误'}`;
        this.fail(id, code, msg);
      });
  }
}

export const taskManager = new TaskManager();
