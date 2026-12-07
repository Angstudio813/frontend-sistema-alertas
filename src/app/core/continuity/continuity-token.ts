import { InjectionToken } from '@angular/core';
import type { FailoverService } from './failover.service';

export const OPTIONAL_CONTINUITY = new InjectionToken<FailoverService>('PonteAlerta continuity routing');
