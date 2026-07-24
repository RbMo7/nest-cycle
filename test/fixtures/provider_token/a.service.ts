import { Injectable, Inject } from '@nestjs/common';
@Injectable()
export class AService { constructor(@Inject('B_TOKEN') private b: unknown) {} }
