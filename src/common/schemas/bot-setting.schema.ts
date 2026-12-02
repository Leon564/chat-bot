import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type BotSettingDocument = BotSetting & Document;

/**
 * Un ajuste del bot cambiado por comando (`!config`, `!videos`, `!memoria`…).
 * Un documento por ajuste, con `key` = la ruta de la config (`music.perHour`):
 * así volver al `.env` es borrar el documento, y dos cambios a ajustes
 * distintos nunca se pisan. Sólo se guardan los ajustes que alguien movió; el
 * resto sigue saliendo del `.env` (ver `BotSettingsService`).
 */
@Schema({ timestamps: true, collection: 'bot_settings' })
export class BotSetting {
  @Prop({ required: true, unique: true })
  key: string;

  @Prop({ type: MongooseSchema.Types.Mixed })
  value: unknown;

  /** Quién lo cambió por última vez (nombre tal como se muestra). */
  @Prop({ type: String, default: '' })
  updatedBy: string;

  updatedAt?: Date;
}

export const BotSettingSchema = SchemaFactory.createForClass(BotSetting);
