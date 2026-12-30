import { DurableObject } from 'cloudflare:workers';
import { repository } from './lib/blog/repository.ts';

// Only the server has this binding. There is no public fetch handler.
export class BlogLibrary extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.posts = repository((sql, ...values) =>
      ctx.storage.sql.exec(sql, ...values).toArray(),
    );
  }
  list(lang, page) {
    return this.posts.list(lang, page);
  }
  get(slug, publicOnly) {
    return this.posts.get(slug, publicOnly);
  }
  entries() {
    return this.posts.entries();
  }
  change(command, publisher) {
    return this.posts.change(command, publisher);
  }
}
