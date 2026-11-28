export interface AdminLoginDto {
  username: string;
  pass: string;
}

export interface AdminLoginVo {
  accessToken: string;
  tokenType: string;
  forcePasswordChange: boolean;
}

export interface AdminInfo {
  id: number;
  username: string;
  roles: string[];
  forcePasswordChange: boolean;
}

export interface AdminChangePasswordDto {
  oldPassword: string;
  newPassword: string;
}

export interface AdminSecurityVo {
  forcePasswordChange: boolean;
}
