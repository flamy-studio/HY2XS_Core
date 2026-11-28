package dto

// ConfigDto удалён вместе с маршрутом GET /config/getConfig: чтение
// произвольного ключа таблицы `config` было точечным входом к JWT- и
// peer-ключам. Чтение идёт через ConfigsDto и allowlist.

type ConfigsDto struct {
	Keys []string `json:"keys" form:"keys" validate:"required"`
}

type ConfigUpdateDto struct {
	Key   *string `json:"key" form:"key" validate:"required,min=1,max=128"`
	Value *string `json:"value" form:"value" validate:"required,min=0,max=128"`
}

type ConfigsUpdateDto struct {
	ConfigUpdateDtos []ConfigUpdateDto `json:"configUpdateDtos" form:"configUpdateDtos" validate:"required"`
}
