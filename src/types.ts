export type StudentStatus = 'pending' | 'approved' | 'rejected';

export interface Student {
  id: number;
  line_user_id: string;
  line_name: string;
  line_picture: string;
  seat_no: number;
  full_name: string;
  class_room: string;
  phone: string;
  guardian_phone: string;
  status: StudentStatus;
  review_note: string;
  pending_edit: string | null; // JSON คำขอแก้ไขจากนักเรียนที่อนุมัติแล้ว (null=ไม่มี)
  created_at: string;
}

export type ZoneType = 'circle' | 'polygon';

export interface Zone {
  id: number;
  name: string;
  type: ZoneType;
  center_lat: number;
  center_lng: number;
  radius_m: number;
  polygon: string | null; // JSON [[lat,lng],...] เมื่อ type=polygon
  active: number; // 0 | 1
  created_at: string;
}

export type CheckinStatus = 'in_range' | 'out_of_range';

export interface Checkin {
  id: number;
  student_id: number;
  zone_id: number | null;
  lat: number;
  lng: number;
  distance_m: number;
  status: CheckinStatus;
  checked_at: string;
}

export interface Teacher {
  id: number;
  username: string;
  password_hash: string;
  full_name: string;
  line_user_id: string | null;    // LINE userId ที่ครูเชื่อมไว้ (null = ยังไม่เชื่อม)
  line_connect_code: string | null; // โค้ดยืนยันชั่วคราวตอนกำลังเชื่อม
}

// payload ที่ฝังใน token
export interface TokenPayload {
  role: 'student' | 'teacher';
  sub: string; // student.line_user_id หรือ teacher.username
  id?: number; // db id ถ้ามี
  exp: number; // epoch seconds
}

// โปรไฟล์ที่ได้จาก LINE (จริงหรือ mock)
export interface LineProfile {
  userId: string;
  displayName: string;
  pictureUrl?: string;
}
