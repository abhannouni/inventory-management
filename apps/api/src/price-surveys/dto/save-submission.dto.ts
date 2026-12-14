import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsNumber, IsOptional, IsUUID, ValidateNested } from 'class-validator';

export class SaveItemDto {
  @ApiProperty({ example: 'uuid-of-item' })
  @IsUUID()
  id: string;

  @ApiPropertyOptional({ example: 45.5 })
  @IsOptional()
  @IsNumber()
  price_normal?: number | null;

  @ApiPropertyOptional({ example: 39.9 })
  @IsOptional()
  @IsNumber()
  price_promo?: number | null;
}

export class SaveSubmissionDto {
  @ApiProperty({ type: [SaveItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SaveItemDto)
  items: SaveItemDto[];
}
