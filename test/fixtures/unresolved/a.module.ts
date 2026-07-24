import { Module } from '@nestjs/common';
import { BModule } from './b.module';

const core = [BModule];

// spread can't be read statically -> counted as unresolved, no cycle
@Module({ imports: [...core] })
export class AModule {}
