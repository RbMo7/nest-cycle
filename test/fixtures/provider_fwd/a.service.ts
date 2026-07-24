import { Injectable } from '@nestjs/common';
import { BService } from './b.service';
@Injectable()
export class AService { constructor(private b: BService) {} }
