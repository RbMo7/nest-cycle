import { Module } from '@nestjs/common';
import { BModule } from './b.module';
import { CModule } from './c.module';

// two loops: A->B->C->A and A->C->A
@Module({ imports: [BModule, CModule] })
export class AModule {}
