import { Module } from '@nestjs/common';

// module imports itself
@Module({ imports: [AModule] })
export class AModule {}
