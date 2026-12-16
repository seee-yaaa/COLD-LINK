import mongoose from 'mongoose';

export const USER_ROLES = ['Farmer', 'Owner', 'Transporter'];

const userSchema = new mongoose.Schema(
  {
    user_id: {
      type: String,
      required: [true, 'user_id is required'],
      trim: true,
      uppercase: true
    },
    name: {
      type: String,
      required: [true, 'name is required'],
      trim: true
    },
    phone: {
      type: String,
      required: [true, 'phone is required'],
      trim: true
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'email must be a valid email address']
    },
    role: {
      type: String,
      required: [true, 'role is required'],
      enum: {
        values: USER_ROLES,
        message: 'role must be Farmer, Owner, or Transporter'
      }
    },
    district: {
      type: String,
      required: [true, 'district is required'],
      trim: true
    },
    password_hash: {
      type: String,
      required: [true, 'password_hash is required'],
      select: false
    }
  },
  {
    timestamps: true,
    collection: 'users',
    toJSON: {
      transform(_doc, ret) {
        delete ret.password_hash;
        delete ret.__v;
        return ret;
      }
    }
  }
);

userSchema.index({ user_id: 1 }, { unique: true });
userSchema.index({ phone: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true, sparse: true });
userSchema.index({ role: 1 });

export const User = mongoose.models.User || mongoose.model('User', userSchema);
