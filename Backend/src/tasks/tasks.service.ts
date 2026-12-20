import { Injectable, NotFoundException } from '@nestjs/common';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Priority = 'low' | 'medium' | 'high';

export interface Task {
  id: number;
  userId: string;
  title: string;
  priority: Priority;
  dueDate: string | null;
  done: boolean;
}

// tasks.md at the repo root, wherever the server is started from
// (__dirname is src/tasks under ts-node, dist/tasks after build → ../../.. either way).
const FILE = join(__dirname, '../../../tasks.md');

/**
 * Plain domain service. It knows nothing about LLMs: the tools call it,
 * exactly like a controller would. Tasks are stored as JSON inside tasks.md.
 * ponytail: rewrites the whole file on every change; use a database if it grows.
 */
@Injectable()
export class TasksService {
  /** Every method takes userId: a user only ever sees their own tasks. */
  search(userId: string, query: string | null, includeDone: boolean): Task[] {
    const q = query?.toLowerCase();
    return this.load()
      .filter((t) => t.userId === userId)
      .filter((t) => includeDone || !t.done)
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .slice(0, 10); // keep tool output small: it is paid for on every later step
  }

  create(userId: string, input: { title: string; priority: Priority; dueDate: string | null }): Task {
    const tasks = this.load();
    const task: Task = { id: Math.max(0, ...tasks.map((t) => t.id)) + 1, userId, ...input, done: false };
    this.save([...tasks, task]);
    return task;
  }

  complete(userId: string, id: number): Task {
    const tasks = this.load();
    const task = tasks.find((t) => t.id === id && t.userId === userId);
    if (!task) throw new NotFoundException(`No task with id ${id}`);
    task.done = true;
    this.save(tasks);
    return task;
  }

  private load(): Task[] {
    if (!existsSync(FILE)) return [];
    // Tolerate a BOM and Windows (CRLF) line endings from hand edits.
    const raw = readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    // Accept ```json fences, plain ``` fences, or bare JSON.
    const body = raw.match(/```(?:json)?\s*\n([\s\S]*?)```/)?.[1] ?? raw.replace(/```\w*/g, '');
    try {
      const data = JSON.parse(body.trim() || '[]');
      if (!Array.isArray(data)) throw new Error('expected a JSON array');
      return data;
    } catch (e) {
      // Fail loudly: a broken file must never look like "no tasks"
      // (create() would then overwrite it and lose every task).
      throw new Error(`tasks.md could not be read: ${(e as Error).message}`);
    }
  }

  private save(tasks: Task[]): void {
    writeFileSync(FILE, '```json\n' + JSON.stringify(tasks, null, 2) + '\n```\n');
  }
}
