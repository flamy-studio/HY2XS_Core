package dto

type Hysteria2AuthDto struct {
	Addr *string `json:"addr" form:"addr" validate:"required"`
	Auth *string `json:"auth" form:"auth" validate:"required"`
	Tx   *int64  `json:"tx" form:"tx" validate:"required"`
}
