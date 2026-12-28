import { Inject, Injectable, Module } from "@nestjs/common";
import { AppLifecycle } from "../../infrastructure/lifecycle.js";
import { stopReviewCli } from "./cli-process.js";
import { ContentReviewController } from "./content-review.controller.js";
import { abortAll } from "./engine.js";
import { interruptRunning } from "./store.js";

@Injectable()
class ContentReviewRuntime {
  constructor(@Inject(AppLifecycle) lifecycle: AppLifecycle) {
    lifecycle.register("content-review", {
      start: interruptRunning,
      stop: () => { abortAll(); stopReviewCli(); },
    });
  }
}

@Module({ controllers: [ContentReviewController], providers: [ContentReviewRuntime] })
export class ContentReviewModule {}
