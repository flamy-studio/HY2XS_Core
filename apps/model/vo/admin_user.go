package vo

type AdminInfoVo struct {
	Id                  int64    `json:"id"`
	Username            string   `json:"username"`
	Roles               []string `json:"roles"`
	ForcePasswordChange bool     `json:"forcePasswordChange"`
}
