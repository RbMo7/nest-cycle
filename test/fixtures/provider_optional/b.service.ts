import { Injectable, Optional } from '@nestjs/common';
import { AService } from './a.service';
@Injectable()
export class BService {
  // @Optional() cycle -> Nest injects undefined, no crash -> not a cycle
  constructor(@Optional() private a: AService) {}
}
