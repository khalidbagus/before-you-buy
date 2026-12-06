export class ScenarioGuardController {
  private captureSeq = 0;
  private advisorSeq = 0;
  private lastRuntimeGeneration: number | null = null;

  beginCaptureResolution(): number {
    this.captureSeq += 1;
    this.advisorSeq += 1;
    return this.captureSeq;
  }

  isCaptureCurrent(seq: number): boolean {
    return seq === this.captureSeq;
  }

  beginAdvisorRequest(): number {
    this.advisorSeq += 1;
    return this.advisorSeq;
  }

  isAdvisorCurrent(seq: number): boolean {
    return seq === this.advisorSeq;
  }

  invalidateAdvisor(): void {
    this.advisorSeq += 1;
  }

  invalidateAll(): void {
    this.captureSeq += 1;
    this.advisorSeq += 1;
  }

  syncRuntimeGeneration(generation: number): boolean {
    if (this.lastRuntimeGeneration === null) {
      this.lastRuntimeGeneration = generation;
      return false;
    }
    if (this.lastRuntimeGeneration !== generation) {
      this.lastRuntimeGeneration = generation;
      this.invalidateAll();
      return true;
    }
    return false;
  }

  getCaptureSeq(): number {
    return this.captureSeq;
  }

  getAdvisorSeq(): number {
    return this.advisorSeq;
  }
}
