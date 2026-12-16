import mongoose from 'mongoose';

const passwordResetTokenSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'user reference is required']
    },
    user_id: {
      type: String,
      required: [true, 'user_id is required'],
      trim: true,
      uppercase: true
    },
    token_hash: {
      type: String,
      required: [true, 'token_hash is required'],
      trim: true
    },
    expiresAt: {
      type: Date,
      required: [true, 'expiresAt is required']
    },
    usedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true,
    collection: 'password_reset_tokens',
    toJSON: {
      transform(_doc, ret) {
        delete ret.token_hash;
        delete ret.__v;
        return ret;
      }
    }
  }
);

passwordResetTokenSchema.index({ token_hash: 1 }, { unique: true });
passwordResetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
passwordResetTokenSchema.index({ user: 1, usedAt: 1 });

export const PasswordResetToken =
  mongoose.models.PasswordResetToken || mongoose.model('PasswordResetToken', passwordResetTokenSchema);
